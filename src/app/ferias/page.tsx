"use client";

// Aba "Férias": só para acompanhar as férias marcadas (de férias agora, próximas e
// as que já passaram). Marcar ou mudar férias continua na tela Equipe.

import { useEffect, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { supabase, variaveisConfiguradas } from "@/lib/supabase";
import {
  CAMPOS_FERIAS,
  CAMPOS_FUNCIONARIO_ESCALA,
  type Ferias,
  type FuncionarioEscala as Funcionario,
} from "@/lib/tipos";
import { hojeISO } from "@/lib/datas";
import { AvisoErro, AvisoSemVariaveis, mensagemDeErro } from "@/components/AvisoBanco";

// A data de hoje vem do celular (no servidor não há "hoje": fica vazio).
const nadaParaOuvir = () => () => {};
function useHoje(): string {
  return useSyncExternalStore(nadaParaOuvir, hojeISO, () => "");
}

/** "2027-01-04" -> "04/01/2027" */
function dataCompleta(iso: string): string {
  const [ano, mes, dia] = iso.split("-");
  return `${dia}/${mes}/${ano}`;
}

/** Dias de "de" até "ate" (as duas datas contam). */
function diasEntre(de: string, ate: string): number {
  return Math.round((Date.parse(ate) - Date.parse(de)) / 86_400_000) + 1;
}

function dias(n: number): string {
  return `${n} ${n === 1 ? "dia" : "dias"}`;
}

type Item = { ferias: Ferias; funcionario: Funcionario | undefined };

function CartaoFerias({ item, hoje }: { item: Item; hoje: string }) {
  const { ferias: f, funcionario } = item;
  const total = diasEntre(f.inicio, f.fim);
  let situacao: { texto: string; cor: string } | null = null;
  if (f.inicio <= hoje && hoje <= f.fim) {
    const faltam = diasEntre(hoje, f.fim) - 1;
    const volta = dataCompleta(
      new Date(Date.parse(f.fim) + 86_400_000).toISOString().slice(0, 10),
    );
    situacao = {
      texto: faltam === 0 ? `Último dia hoje · volta em ${volta}` : `Faltam ${dias(faltam)} · volta em ${volta}`,
      cor: "text-sky-800",
    };
  } else if (f.inicio > hoje) {
    const faltam = diasEntre(hoje, f.inicio) - 1;
    situacao = {
      texto: faltam === 1 ? "Começa amanhã" : `Começa daqui a ${dias(faltam)}`,
      cor: "text-amber-800",
    };
  }
  return (
    <li className="cartao space-y-1">
      <div className="flex items-baseline justify-between gap-3">
        <p className="min-w-0 text-lg font-semibold">
          {funcionario?.nome ?? "Pessoa removida"}
          {funcionario && !funcionario.ativo && (
            <span className="ml-1 text-sm font-normal text-neutral-500">(desativado)</span>
          )}
        </p>
        <span className="shrink-0 font-semibold text-sky-800">{dias(total)}</span>
      </div>
      {funcionario && <p className="text-sm text-neutral-600">{funcionario.funcao}</p>}
      <p className="text-neutral-800">
        de <strong>{dataCompleta(f.inicio)}</strong> a <strong>{dataCompleta(f.fim)}</strong>
      </p>
      {situacao && <p className={`text-sm font-semibold ${situacao.cor}`}>{situacao.texto}</p>}
    </li>
  );
}

export default function PaginaFerias() {
  const semVariaveis = !variaveisConfiguradas();
  const hoje = useHoje();
  const [ferias, setFerias] = useState<Ferias[]>([]);
  const [funcionarios, setFuncionarios] = useState<Funcionario[]>([]);
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState<string | null>(null);
  const [verPassadas, setVerPassadas] = useState(false);

  useEffect(() => {
    if (semVariaveis) return;
    let valido = true;
    const db = supabase();
    Promise.all([
      db.from("ferias").select(CAMPOS_FERIAS).order("inicio"),
      db.from("funcionarios").select(CAMPOS_FUNCIONARIO_ESCALA),
    ])
      .then(([rFerias, rFuncionarios]) => {
        if (!valido) return;
        if (rFerias.error) throw rFerias.error;
        if (rFuncionarios.error) throw rFuncionarios.error;
        setFerias((rFerias.data ?? []) as Ferias[]);
        setFuncionarios((rFuncionarios.data ?? []) as Funcionario[]);
        setErro(null);
      })
      .then(undefined, (e: unknown) => {
        if (valido) setErro(mensagemDeErro(e));
      })
      .then(() => {
        if (valido) setCarregando(false);
      });
    return () => {
      valido = false;
    };
  }, [semVariaveis]);

  if (semVariaveis) return <AvisoSemVariaveis />;

  const porId = new Map(funcionarios.map((f) => [f.id, f]));
  const itens: Item[] = ferias.map((f) => ({ ferias: f, funcionario: porId.get(f.funcionario_id) }));
  const porNome = (a: Item, b: Item) =>
    (a.funcionario?.nome ?? "").localeCompare(b.funcionario?.nome ?? "", "pt-BR");
  const agora = itens
    .filter((i) => i.ferias.inicio <= hoje && hoje <= i.ferias.fim)
    .sort((a, b) => a.ferias.fim.localeCompare(b.ferias.fim) || porNome(a, b));
  const proximas = itens
    .filter((i) => i.ferias.inicio > hoje)
    .sort((a, b) => a.ferias.inicio.localeCompare(b.ferias.inicio) || porNome(a, b));
  const passadas = itens
    .filter((i) => i.ferias.fim < hoje)
    .sort((a, b) => b.ferias.fim.localeCompare(a.ferias.fim) || porNome(a, b));

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl">Férias</h1>
        <p className="text-sm text-neutral-600">
          Para marcar ou mudar férias, use a tela{" "}
          <Link href="/equipe" className="font-semibold underline">
            Equipe
          </Link>
          .
        </p>
      </div>

      {erro && <AvisoErro mensagem={erro} />}

      {carregando || !hoje ? (
        <p className="text-neutral-600">Carregando as férias...</p>
      ) : itens.length === 0 ? (
        !erro && <p className="cartao text-neutral-700">Nenhuma férias marcada.</p>
      ) : (
        <>
          <section className="space-y-2" aria-label="De férias agora">
            <h2 className="text-xl">De férias agora ({agora.length})</h2>
            {agora.length === 0 ? (
              <p className="text-neutral-600">Ninguém de férias hoje.</p>
            ) : (
              <ul className="space-y-2">
                {agora.map((i) => (
                  <CartaoFerias key={i.ferias.id} item={i} hoje={hoje} />
                ))}
              </ul>
            )}
          </section>

          <section className="space-y-2" aria-label="Próximas férias">
            <h2 className="text-xl">Próximas férias ({proximas.length})</h2>
            {proximas.length === 0 ? (
              <p className="text-neutral-600">Nenhuma férias marcada para frente.</p>
            ) : (
              <ul className="space-y-2">
                {proximas.map((i) => (
                  <CartaoFerias key={i.ferias.id} item={i} hoje={hoje} />
                ))}
              </ul>
            )}
          </section>

          {passadas.length > 0 && (
            <section className="space-y-2" aria-label="Férias que já passaram">
              <button
                type="button"
                className="botao-secundario w-full"
                aria-expanded={verPassadas}
                onClick={() => setVerPassadas((v) => !v)}
              >
                {verPassadas ? "Esconder férias que já passaram" : `Ver férias que já passaram (${passadas.length})`}
              </button>
              {verPassadas && (
                <ul className="space-y-2">
                  {passadas.map((i) => (
                    <CartaoFerias key={i.ferias.id} item={i} hoje={hoje} />
                  ))}
                </ul>
              )}
            </section>
          )}
        </>
      )}
    </div>
  );
}
