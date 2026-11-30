"use client";

// "Minha escala": página do link pessoal de cada funcionário (sem login).
// Mostra só a escala da pessoa do link, da semana atual e das 5 seguintes (6 semanas).
// Os dados vêm da função escala_do_link do banco, que não devolve CPF, telefone
// nem dados de outras pessoas. Funcionário desativado ou link trocado: "Link inválido".

import { useParams } from "next/navigation";
import { useEffect, useState, useSyncExternalStore } from "react";
import { supabase, variaveisConfiguradas } from "@/lib/supabase";
import { identidade } from "@/config/identidade";
import type { EscalaDoLink } from "@/lib/tipos";
import { DIAS_SEMANA_CURTO, diaMes, hojeISO, inicioDaSemana, paraData, somarDias } from "@/lib/datas";
import { semanaBase } from "@/lib/semanas";

const SEMANAS = 6;

const nadaParaOuvir = () => () => {};
function useHoje(): string {
  return useSyncExternalStore(nadaParaOuvir, hojeISO, () => "");
}

type Situacao =
  | { tipo: "turno"; turnos: string[] }
  | { tipo: "folga" }
  | { tipo: "folga-fixa" }
  | { tipo: "ferias" }
  | { tipo: "fechado"; motivo: string }
  | { tipo: "a-definir" };

function situacaoDoDia(dados: EscalaDoLink, dia: string, semanasMontadas: Set<string>): Situacao {
  const fechado = dados.fechados.find((d) => d.data === dia);
  if (fechado) return { tipo: "fechado", motivo: fechado.motivo };
  const turnos = dados.escalas.filter((e) => e.data === dia).map((e) => e.turno);
  if (turnos.length > 0) return { tipo: "turno", turnos };
  if (dados.ferias.some((f) => f.inicio <= dia && dia <= f.fim)) return { tipo: "ferias" };
  if (dados.folgas_fixas.includes(dia)) return { tipo: "folga-fixa" };
  // Ninguém escalado na semana inteira: a escala ainda não foi montada (não é folga).
  // Numa semana já montada, dia sem ninguém escalado é folga para todos (ex.: 31/12).
  if (!semanasMontadas.has(inicioDaSemana(dia))) return { tipo: "a-definir" };
  return { tipo: "folga" };
}

const ESTILO: Record<Situacao["tipo"], string> = {
  turno: "border-neutral-200 bg-white text-neutral-900",
  folga: "border-green-400 bg-green-50 text-green-900",
  "folga-fixa": "border-green-400 bg-green-50 text-green-900",
  ferias: "border-sky-300 bg-sky-50 text-sky-900",
  fechado: "border-neutral-300 bg-neutral-100 text-neutral-600",
  "a-definir": "border-dashed border-neutral-300 bg-white text-neutral-500",
};

function textoDaSituacao(s: Situacao): string {
  switch (s.tipo) {
    case "turno":
      return s.turnos.join(" e ");
    case "folga":
      return "Folga";
    case "folga-fixa":
      return "Folga (fixa)";
    case "ferias":
      return "Férias";
    case "fechado":
      return `Fechado · ${s.motivo}`;
    case "a-definir":
      return "A definir";
  }
}

export default function MinhaEscala() {
  const params = useParams<{ codigo: string }>();
  const codigo = typeof params?.codigo === "string" ? params.codigo : "";
  const hoje = useHoje();
  const inicio = hoje ? semanaBase(hoje) : "";
  const fim = inicio ? somarDias(inicio, SEMANAS * 7 - 1) : "";

  const [dados, setDados] = useState<EscalaDoLink | null>(null);
  const [estado, setEstado] = useState<"carregando" | "ok" | "invalido" | "erro">("carregando");

  useEffect(() => {
    if (!inicio || !variaveisConfiguradas()) return;
    let valido = true;
    supabase()
      .rpc("escala_do_link", { p_codigo: codigo, p_inicio: inicio, p_fim: fim })
      .then(({ data, error }) => {
        if (!valido) return;
        if (error) {
          setEstado("erro");
          return;
        }
        if (!data) {
          setEstado("invalido");
          return;
        }
        setDados(data as EscalaDoLink);
        setEstado("ok");
      });
    return () => {
      valido = false;
    };
  }, [codigo, inicio, fim]);

  if (estado === "carregando") {
    return <p className="text-center text-neutral-600">Carregando a sua escala...</p>;
  }
  if (estado === "invalido") {
    return (
      <div className="cartao space-y-2 text-center">
        <h1 className="text-2xl">Link inválido</h1>
        <p className="text-neutral-700">
          Este link não funciona mais. Peça um link novo ao responsável pela escala.
        </p>
      </div>
    );
  }
  if (estado === "erro" || !dados) {
    return (
      <div className="cartao space-y-2 text-center">
        <h1 className="text-2xl">Não deu para carregar</h1>
        <p className="text-neutral-700">Tente abrir o link de novo daqui a pouco.</p>
      </div>
    );
  }

  const semanas = Array.from({ length: SEMANAS }, (_, i) => somarDias(inicio, i * 7));
  const semanasMontadas = new Set(dados.dias_montados.map((d) => inicioDaSemana(d)));

  return (
    <div className="space-y-4">
      <section className="cartao text-center">
        <h1 className="text-2xl">Olá, {dados.nome}!</h1>
        <p className="text-neutral-700">
          {dados.funcao}
          {dados.turno_padrao ? ` · ${dados.turno_padrao}` : ""}
        </p>
        <p className="mt-1 text-sm text-neutral-600">Sua escala no {identidade.nome}</p>
      </section>

      {semanas.map((domingo) => {
        const dias = Array.from({ length: 7 }, (_, i) => somarDias(domingo, i));
        const situacoes = dias.map((d) => situacaoDoDia(dados, d, semanasMontadas));
        const folgas = situacoes.filter((s) => s.tipo === "folga" || s.tipo === "folga-fixa").length;
        const aDefinir = situacoes.every((s) => s.tipo === "a-definir" || s.tipo === "fechado");
        // Com algum dia ainda sem escala, a contagem de folgas não está fechada: não mostra.
        const temDiaADefinir = situacoes.some((s) => s.tipo === "a-definir");
        return (
          <section key={domingo} className="cartao space-y-2" aria-label={`Semana de ${diaMes(domingo)}`}>
            <div className="flex items-baseline justify-between gap-2">
              <h2 className="text-lg">
                {diaMes(domingo)} a {diaMes(dias[6])}
              </h2>
              {!temDiaADefinir && (
                <span className="text-sm font-semibold text-green-800">
                  {folgas} {folgas === 1 ? "folga" : "folgas"}
                </span>
              )}
            </div>
            {aDefinir ? (
              <p className="text-sm text-neutral-600">A escala desta semana ainda não foi montada.</p>
            ) : (
              <ul className="space-y-1.5">
                {dias.map((dia, i) => {
                  const s = situacoes[i];
                  const ehHoje = dia === hoje;
                  return (
                    <li
                      key={dia}
                      className={`flex items-center justify-between gap-3 rounded-lg border px-3 py-2 ${ESTILO[s.tipo]} ${
                        ehHoje ? "ring-2 ring-detalhe" : ""
                      }`}
                    >
                      <span className="font-semibold">
                        {DIAS_SEMANA_CURTO[paraData(dia).getDay()]} {diaMes(dia)}
                        {ehHoje && <span className="ml-1 text-xs font-normal">(hoje)</span>}
                      </span>
                      <span className="text-right font-semibold">{textoDaSituacao(s)}</span>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        );
      })}

      <p className="text-center text-xs text-neutral-500">
        Este link é só seu: não repasse. Se a escala mudar, é só abrir o link de novo.
      </p>
    </div>
  );
}
