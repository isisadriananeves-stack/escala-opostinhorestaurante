-- =====================================================================
-- Sistema de escala · estrutura do banco de dados (Supabase / Postgres)
-- Cole este arquivo inteiro no SQL Editor do Supabase e clique em Run.
-- Pode rodar mais de uma vez sem problema.
-- =====================================================================

create extension if not exists "pgcrypto";

-- Funcionários do restaurante
create table if not exists funcionarios (
  id uuid primary key default gen_random_uuid(),
  nome text not null,
  funcao text not null,
  telefone text,
  cpf text unique,
  ativo boolean not null default true,
  criado_em timestamptz not null default now()
);
-- Sexo (F/M), usado na regra de folga aos domingos
alter table funcionarios add column if not exists sexo text check (sexo in ('F', 'M'));
-- Só os 4 últimos números do CPF, preenchidos pelo próprio banco.
-- As telas mostram só isto; o CPF completo fica no servidor.
alter table funcionarios
  add column if not exists cpf_final text generated always as (right(cpf, 4)) stored;
-- Data em que a pessoa entrou no restaurante (mostrada no crachá da tela Início).
-- Pode vir do Pontomais (data de admissão) ou ser preenchida na tela Equipe.
alter table funcionarios add column if not exists data_admissao date;

-- Conferências do cadastro (o site confere as mesmas regras em src/lib/validacao.ts)
-- Nome: entre 2 e 60 letras
alter table funcionarios drop constraint if exists funcionarios_nome_tamanho;
alter table funcionarios add constraint funcionarios_nome_tamanho
  check (char_length(btrim(nome)) between 2 and 60);
-- Telefone: (DD) 9XXXX-XXXX (celular) ou (DD) XXXX-XXXX (fixo, começa com 2 a 5)
alter table funcionarios drop constraint if exists funcionarios_telefone_formato;
alter table funcionarios add constraint funcionarios_telefone_formato
  check (telefone is null or telefone ~ '^\([1-9][1-9]\) (9[0-9]{4}|[2-5][0-9]{3})-[0-9]{4}$');
-- CPF: sempre 11 números
alter table funcionarios drop constraint if exists funcionarios_cpf_formato;
alter table funcionarios add constraint funcionarios_cpf_formato
  check (cpf is null or cpf ~ '^[0-9]{11}$');
-- Data de entrada: nem no futuro, nem antes de 1950
alter table funcionarios drop constraint if exists funcionarios_admissao_valida;
alter table funcionarios add constraint funcionarios_admissao_valida
  check (data_admissao is null or data_admissao between date '1950-01-01' and current_date);

-- Conta dos dígitos verificadores do CPF
create or replace function cpf_valido(cpf text) returns boolean
language plpgsql immutable as $$
declare
  soma int; resto int; i int;
begin
  if cpf is null or cpf !~ '^[0-9]{11}$' or cpf ~ '^(.)\1{10}$' then
    return false;  -- formato errado ou todos os números iguais
  end if;
  soma := 0;
  for i in 1..9 loop soma := soma + substr(cpf, i, 1)::int * (11 - i); end loop;
  resto := (soma * 10) % 11 % 10;
  if resto <> substr(cpf, 10, 1)::int then return false; end if;
  soma := 0;
  for i in 1..10 loop soma := soma + substr(cpf, i, 1)::int * (12 - i); end loop;
  resto := (soma * 10) % 11 % 10;
  return resto = substr(cpf, 11, 1)::int;
end $$;

-- Confere o CPF só quando ele é cadastrado ou trocado
-- (os CPFs fictícios dos dados de exemplo continuam valendo)
create or replace function funcionarios_confere_cpf() returns trigger
language plpgsql as $$
begin
  if new.cpf is not null
     and (tg_op = 'INSERT' or new.cpf is distinct from old.cpf)
     and not cpf_valido(new.cpf) then
    raise exception 'CPF inválido' using errcode = '23514',
      hint = 'Confira os números do CPF.';
  end if;
  return new;
end $$;
-- (o gatilho que chama esta conferência é ligado no fim do arquivo,
--  depois dos dados de exemplo, que usam CPFs fictícios)

-- Turnos de trabalho (ex.: Almoço, Jantar)
create table if not exists turnos (
  id uuid primary key default gen_random_uuid(),
  nome text not null unique,
  hora_inicio time not null,
  hora_fim time not null,
  ordem int not null default 0
);
-- Função que pode trabalhar no turno (ex.: 'Caixa'); null = qualquer função.
-- Quem é de uma função com turno próprio só trabalha nesse turno (gatilho confere_funcao_do_turno).
alter table turnos add column if not exists funcao text;

-- Turno em que cada pessoa costuma trabalhar (usado no "Preencher semana" da aba Folgas).
alter table funcionarios add column if not exists turno_padrao uuid references turnos (id) on delete set null;

-- Escala: quem trabalha em qual turno em qual dia
create table if not exists escalas (
  id uuid primary key default gen_random_uuid(),
  data date not null,
  turno_id uuid not null references turnos (id) on delete cascade,
  funcionario_id uuid not null references funcionarios (id) on delete cascade,
  criado_em timestamptz not null default now(),
  unique (data, turno_id, funcionario_id)
);
create index if not exists escalas_data_idx on escalas (data);

-- Regras da casa: mínimo de pessoas por turno e função
-- dia_semana: 0 = domingo ... 6 = sábado; null = vale para todos os dias
create table if not exists regras (
  id uuid primary key default gen_random_uuid(),
  dia_semana smallint check (dia_semana between 0 and 6),
  turno_id uuid not null references turnos (id) on delete cascade,
  funcao text not null,
  minimo int not null default 1
);

-- Configurações gerais (chave e valor em texto)
create table if not exists configuracoes (
  chave text primary key,
  valor text not null
);

-- ---------------------------------------------------------------------
-- Acesso: só quem fez login E está na lista usuarios_autorizados.
-- Sem login, o banco não mostra nem altera nada.
-- ---------------------------------------------------------------------
alter table funcionarios enable row level security;
alter table turnos enable row level security;
alter table escalas enable row level security;
alter table regras enable row level security;
alter table configuracoes enable row level security;

-- Lista de e-mails que podem usar o sistema.
-- Sem regras de acesso: só é lida e alterada aqui no SQL Editor.
create table if not exists usuarios_autorizados (email text primary key);
alter table usuarios_autorizados enable row level security;
-- Para liberar alguém (crie antes o usuário em Authentication > Users):
-- insert into usuarios_autorizados (email) values (lower('email@exemplo.com'));

-- Pergunta ao banco: "quem está logado está na lista?"
create or replace function usuario_autorizado() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from usuarios_autorizados
    where email = lower(coalesce(auth.jwt() ->> 'email', ''))
  );
$$;
revoke all on function usuario_autorizado() from public, anon;
grant execute on function usuario_autorizado() to authenticated;

do $$
declare t text;
begin
  foreach t in array array['funcionarios','turnos','escalas','regras','configuracoes'] loop
    execute format('drop policy if exists "acesso aberto" on %I', t);
    execute format('drop policy if exists "equipe autorizada" on %I', t);
    execute format('create policy "equipe autorizada" on %I for all to authenticated
                    using (usuario_autorizado()) with check (usuario_autorizado())', t);
  end loop;
end $$;

-- ---------------------------------------------------------------------
-- Folgas fixas de domingo (uma regra por pessoa)
--   tipo 'domingos_do_mes': folga nos domingos do mês indicados (1º a 5º; -1 = último), todo mês.
--   tipo 'quinzenal': folga domingo sim, domingo não, a partir do domingo "inicio".
-- O site confere a mesma conta em src/lib/folgas-domingo.ts.
-- ---------------------------------------------------------------------
create table if not exists folgas_domingo (
  id uuid primary key default gen_random_uuid(),
  funcionario_id uuid not null unique references funcionarios (id) on delete cascade,
  tipo text not null check (tipo in ('domingos_do_mes', 'quinzenal')),
  domingos_do_mes int[],
  inicio date,
  criado_em timestamptz not null default now(),
  constraint folgas_domingo_regra_valida check (
    (tipo = 'domingos_do_mes' and inicio is null and domingos_do_mes is not null
      and cardinality(domingos_do_mes) between 1 and 6 and domingos_do_mes <@ array[-1, 1, 2, 3, 4, 5])
    or
    (tipo = 'quinzenal' and domingos_do_mes is null and inicio is not null
      and extract(dow from inicio) = 0)
  )
);
alter table folgas_domingo enable row level security;
drop policy if exists "equipe autorizada" on folgas_domingo;
create policy "equipe autorizada" on folgas_domingo for all to authenticated
  using (usuario_autorizado()) with check (usuario_autorizado());

-- A pessoa tem folga fixa nesse dia?
create or replace function tem_folga_fixa(funcionario uuid, dia date) returns boolean
language sql stable security definer set search_path = public as $$
  select extract(dow from dia) = 0 and exists (
    select 1 from folgas_domingo f
    where f.funcionario_id = funcionario
      and (
        (f.tipo = 'domingos_do_mes'
          and (((extract(day from dia)::int - 1) / 7 + 1) = any (f.domingos_do_mes)
            -- -1 = último domingo do mês (uma semana depois já é outro mês)
            or (-1 = any (f.domingos_do_mes)
                and extract(month from dia + 7) <> extract(month from dia))))
        or
        (f.tipo = 'quinzenal' and dia >= f.inicio and (dia - f.inicio) % 14 = 0)
      )
  );
$$;
revoke all on function tem_folga_fixa(uuid, date) from public, anon;
grant execute on function tem_folga_fixa(uuid, date) to authenticated;

-- O banco recusa escalar alguém no domingo de folga fixa.
create or replace function escalas_confere_folga_fixa() returns trigger
language plpgsql as $$
begin
  if tem_folga_fixa(new.funcionario_id, new.data) then
    raise exception 'Folga fixa no domingo: esta pessoa não pode ser escalada neste dia.'
      using errcode = 'P0001';
  end if;
  return new;
end $$;
drop trigger if exists confere_folga_fixa on escalas;
create trigger confere_folga_fixa before insert or update of data, funcionario_id on escalas
  for each row execute function escalas_confere_folga_fixa();

-- ---------------------------------------------------------------------
-- Turno da função: o banco recusa escalar alguém fora do turno da sua função
--   turno com função -> só quem é dessa função;
--   quem é de uma função que tem turno próprio -> só nesse turno.
-- O site confere a mesma regra em src/lib/turnos.ts.
-- ---------------------------------------------------------------------
create or replace function escalas_confere_funcao_do_turno() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  funcao_turno text;
  funcao_pessoa text;
begin
  select funcao into funcao_turno from turnos where id = new.turno_id;
  select funcao into funcao_pessoa from funcionarios where id = new.funcionario_id;
  if funcao_turno is not null and lower(btrim(funcao_turno)) <> lower(btrim(funcao_pessoa)) then
    raise exception 'Este turno é só para a função %.', funcao_turno using errcode = 'P0001';
  end if;
  if funcao_turno is null and exists (
    select 1 from turnos where lower(btrim(funcao)) = lower(btrim(funcao_pessoa))
  ) then
    raise exception 'Quem é da função % só trabalha no turno %.', funcao_pessoa, funcao_pessoa
      using errcode = 'P0001';
  end if;
  return new;
end $$;
drop trigger if exists confere_funcao_do_turno on escalas;
create trigger confere_funcao_do_turno before insert or update of turno_id, funcionario_id on escalas
  for each row execute function escalas_confere_funcao_do_turno();

-- ---------------------------------------------------------------------
-- Dias com o restaurante fechado (ex.: Natal). Ninguém é escalado, e o dia
-- NÃO conta como folga na regra de folgas por semana (src/lib/alertas.ts).
-- ---------------------------------------------------------------------
create table if not exists dias_fechados (
  data date primary key,
  motivo text not null check (char_length(btrim(motivo)) between 2 and 60),
  criado_em timestamptz not null default now()
);
alter table dias_fechados enable row level security;
drop policy if exists "equipe autorizada" on dias_fechados;
create policy "equipe autorizada" on dias_fechados for all to authenticated
  using (usuario_autorizado()) with check (usuario_autorizado());

-- O banco recusa escalar alguém num dia fechado.
create or replace function escalas_confere_dia_fechado() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  motivo_dia text;
begin
  select motivo into motivo_dia from dias_fechados where data = new.data;
  if motivo_dia is not null then
    raise exception 'Restaurante fechado neste dia (%): ninguém pode ser escalado.', motivo_dia
      using errcode = 'P0001';
  end if;
  return new;
end $$;
drop trigger if exists confere_dia_fechado on escalas;
create trigger confere_dia_fechado before insert or update of data on escalas
  for each row execute function escalas_confere_dia_fechado();

insert into dias_fechados (data, motivo) values ('2026-12-25', 'Natal')
on conflict (data) do nothing;

-- ---------------------------------------------------------------------
-- Férias (do dia "inicio" ao dia "fim"). Ninguém de férias pode ser escalado.
-- As folgas fixas de domingo não mudam. Semana com férias não cobra o mínimo
-- de folgas (src/lib/alertas.ts).
-- ---------------------------------------------------------------------
create table if not exists ferias (
  id uuid primary key default gen_random_uuid(),
  funcionario_id uuid not null references funcionarios (id) on delete cascade,
  inicio date not null,
  fim date not null,
  criado_em timestamptz not null default now(),
  constraint ferias_periodo_valido check (fim >= inicio and fim - inicio <= 60)
);
create index if not exists ferias_funcionario_idx on ferias (funcionario_id, inicio);
alter table ferias enable row level security;
drop policy if exists "equipe autorizada" on ferias;
create policy "equipe autorizada" on ferias for all to authenticated
  using (usuario_autorizado()) with check (usuario_autorizado());

create or replace function de_ferias(funcionario uuid, dia date) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from ferias f where f.funcionario_id = funcionario and dia between f.inicio and f.fim
  );
$$;
revoke all on function de_ferias(uuid, date) from public, anon;
grant execute on function de_ferias(uuid, date) to authenticated;

-- Férias da mesma pessoa não podem se sobrepor.
create or replace function ferias_confere_sobreposicao() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if exists (
    select 1 from ferias f
    where f.funcionario_id = new.funcionario_id and f.id <> new.id
      and f.inicio <= new.fim and new.inicio <= f.fim
  ) then
    raise exception 'Já existem férias marcadas para esta pessoa nesse período.' using errcode = 'P0001';
  end if;
  return new;
end $$;
drop trigger if exists confere_sobreposicao on ferias;
create trigger confere_sobreposicao before insert or update on ferias
  for each row execute function ferias_confere_sobreposicao();

-- O banco recusa escalar alguém de férias.
create or replace function escalas_confere_ferias() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if de_ferias(new.funcionario_id, new.data) then
    raise exception 'Esta pessoa está de férias neste dia.' using errcode = 'P0001';
  end if;
  return new;
end $$;
drop trigger if exists confere_ferias on escalas;
create trigger confere_ferias before insert or update of data, funcionario_id on escalas
  for each row execute function escalas_confere_ferias();

-- ---------------------------------------------------------------------
-- Link pessoal da escala ("Minha escala"): cada funcionário pode ter um código
-- aleatório e longo. Quem abre /minha-escala/<código> vê só a escala dessa pessoa,
-- sem login. Funcionário desativado: o link para de funcionar.
-- ---------------------------------------------------------------------
alter table funcionarios add column if not exists link_codigo text unique;
alter table funcionarios drop constraint if exists funcionarios_link_codigo_tamanho;
alter table funcionarios add constraint funcionarios_link_codigo_tamanho
  check (link_codigo is null or char_length(link_codigo) >= 24);

-- Devolve só os dados da pessoa do link (sem CPF, sem telefone, sem outras pessoas).
create or replace function escala_do_link(p_codigo text, p_inicio date, p_fim date) returns json
language plpgsql stable security definer set search_path = public as $$
declare
  pessoa funcionarios%rowtype;
begin
  if p_codigo is null or char_length(p_codigo) < 24 then return null; end if;
  if p_inicio is null or p_fim is null or p_fim < p_inicio or p_fim - p_inicio > 62 then return null; end if;
  select * into pessoa from funcionarios where link_codigo = p_codigo and ativo;
  if not found then return null; end if;
  return json_build_object(
    'nome', split_part(btrim(pessoa.nome), ' ', 1),
    'funcao', pessoa.funcao,
    'turno_padrao', (select t.nome from turnos t where t.id = pessoa.turno_padrao),
    'escalas', coalesce((
      select json_agg(json_build_object('data', e.data, 'turno', t.nome) order by e.data, t.ordem)
      from escalas e join turnos t on t.id = e.turno_id
      where e.funcionario_id = pessoa.id and e.data between p_inicio and p_fim), '[]'::json),
    -- Dias em que a escala já foi montada (alguém escalado): só as datas.
    'dias_montados', coalesce((
      select json_agg(distinct e.data) from escalas e where e.data between p_inicio and p_fim), '[]'::json),
    'fechados', coalesce((
      select json_agg(json_build_object('data', d.data, 'motivo', d.motivo) order by d.data)
      from dias_fechados d where d.data between p_inicio and p_fim), '[]'::json),
    'ferias', coalesce((
      select json_agg(json_build_object('inicio', x.inicio, 'fim', x.fim) order by x.inicio)
      from ferias x where x.funcionario_id = pessoa.id and x.inicio <= p_fim and x.fim >= p_inicio), '[]'::json),
    'folgas_fixas', coalesce((
      select json_agg(g.dia order by g.dia)
      from (select d::date as dia from generate_series(p_inicio, p_fim, interval '1 day') d) g
      where tem_folga_fixa(pessoa.id, g.dia)), '[]'::json)
  );
end $$;
revoke all on function escala_do_link(text, date, date) from public;
grant execute on function escala_do_link(text, date, date) to anon, authenticated;

-- ---------------------------------------------------------------------
-- Dados de exemplo (restaurante fictício Vila Tempero)
-- Os CPFs são fictícios e batem com a API de ponto de demonstração.
-- ---------------------------------------------------------------------
insert into turnos (nome, hora_inicio, hora_fim, ordem) values
  ('Almoço', '11:00', '15:30', 1),
  ('Jantar', '18:00', '23:30', 2)
on conflict (nome) do nothing;
-- Turno próprio do caixa (só quem é da função Caixa).
insert into turnos (nome, hora_inicio, hora_fim, ordem, funcao) values
  ('Caixa', '11:36', '21:00', 3, 'Caixa')
on conflict (nome) do nothing;

-- Desliga a conferência de CPF só enquanto os exemplos (CPFs fictícios) entram.
drop trigger if exists confere_cpf on funcionarios;
insert into funcionarios (nome, funcao, telefone, cpf) values
  ('Ana Souza',      'Salão',      '(11) 91234-0001', '12345678901'),
  ('Bruno Lima',     'Cozinha',    '(11) 91234-0002', '23456789012'),
  ('Carla Mendes',   'Caixa',      '(11) 91234-0003', '34567890123'),
  ('Diego Alves',    'Cozinha',    '(11) 91234-0004', '45678901234'),
  ('Elaine Costa',   'Salão',      '(11) 91234-0005', '56789012345'),
  ('Fábio Rocha',    'Bar',        '(11) 91234-0006', '67890123456'),
  ('Gabriela Nunes', 'Salão',      '(11) 91234-0007', '78901234567'),
  ('Henrique Dias',  'Entregador', '(11) 91234-0008', '89012345678')
on conflict (cpf) do nothing;

insert into configuracoes (chave, valor) values
  ('folgas_minimas_semana', '1'),
  ('bloquear_fechar_e_abrir', 'true'),
  ('tolerancia_atraso_minutos', '10'),
  ('hora_extra_minutos', '30')
on conflict (chave) do nothing;

-- Regras de exemplo: todos os dias, 2 no salão e 1 na cozinha por turno;
-- sexta e sábado à noite, 3 no salão e 2 na cozinha.
insert into regras (dia_semana, turno_id, funcao, minimo)
select null, t.id, 'Salão', 2 from turnos t
where not exists (select 1 from regras);
insert into regras (dia_semana, turno_id, funcao, minimo)
select null, t.id, 'Cozinha', 1 from turnos t
where (select count(*) from regras) = 2;
insert into regras (dia_semana, turno_id, funcao, minimo)
select d, t.id, 'Salão', 3 from turnos t, unnest(array[5, 6]) as d
where t.nome = 'Jantar' and (select count(*) from regras) = 4;
insert into regras (dia_semana, turno_id, funcao, minimo)
select d, t.id, 'Cozinha', 2 from turnos t, unnest(array[5, 6]) as d
where t.nome = 'Jantar' and (select count(*) from regras) = 6;

-- ---------------------------------------------------------------------
-- Liga a conferência de CPF (só vale para CPF novo ou trocado).
-- ---------------------------------------------------------------------
drop trigger if exists confere_cpf on funcionarios;
create trigger confere_cpf before insert or update of cpf on funcionarios
  for each row execute function funcionarios_confere_cpf();
