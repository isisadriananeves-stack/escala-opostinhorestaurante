// POST /api/escala/sugerir   corpo: { "inicioSemana": "AAAA-MM-DD" }
// Pede à IA (no servidor, com a ANTHROPIC_API_KEY) uma proposta de escala para a
// semana que começa nessa segunda-feira (segunda a domingo), seguindo as regras de src/config/regras.ts.
// Não salva nada: devolve a proposta para o dono aprovar na tela.
// Só responde para quem está conectado e liberado (veja src/lib/login-servidor.ts).

import { REGRAS } from "@/config/regras";
import { periodoParaConferir } from "@/lib/alertas";
import { paraData } from "@/lib/datas";
import { PRIMEIRA_SEMANA } from "@/lib/semanas";
import { ErroIA, sugerirEscala } from "@/lib/integracoes/anthropic";
import { conferirLogin } from "@/lib/login-servidor";
import {
  CAMPOS_DIA_FECHADO,
  CAMPOS_FERIAS,
  CAMPOS_FOLGA_DOMINGO,
  CAMPOS_FUNCIONARIO_ESCALA,
  CAMPOS_TURNO,
  type Escala,
  type DiaFechado,
  type Ferias,
  type FolgaDomingo,
  type FuncionarioEscala,
  type RespostaSugestao,
  type Turno,
} from "@/lib/tipos";

export const dynamic = "force-dynamic";
// A IA pode levar alguns minutos para pensar na semana inteira.
export const maxDuration = 300;

export async function POST(request: Request) {
  const login = await conferirLogin(request);
  if (!login.ok) {
    return Response.json({ erro: login.erro }, { status: login.status });
  }

  let inicioSemana = "";
  try {
    const corpo = (await request.json()) as { inicioSemana?: unknown };
    if (typeof corpo.inicioSemana === "string") inicioSemana = corpo.inicioSemana;
  } catch {
    // corpo inválido: cai na validação abaixo
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(inicioSemana) || paraData(inicioSemana).getDay() !== 1) {
    return Response.json(
      { erro: "Semana inválida. Envie a segunda-feira no formato AAAA-MM-DD." },
      { status: 400 },
    );
  }
  if (inicioSemana < PRIMEIRA_SEMANA) {
    return Response.json(
      { erro: "As escalas começam na semana de " + PRIMEIRA_SEMANA.split("-").reverse().join("/") + "." },
      { status: 400 },
    );
  }

  let turnos: Turno[];
  let funcionarios: FuncionarioEscala[];
  let escalas: Escala[];
  let folgasFixas: FolgaDomingo[];
  let diasFechados: DiaFechado[];
  let escalasModelo: Escala[];
  let ferias: Ferias[];
  try {
    const { inicio, fim } = periodoParaConferir(inicioSemana);
    const modelo = REGRAS.semanasModelo;
    const [t, f, e, fx, df, m, fe] = await Promise.all([
      login.db.from("turnos").select(CAMPOS_TURNO).order("ordem"),
      login.db.from("funcionarios").select(CAMPOS_FUNCIONARIO_ESCALA).eq("ativo", true).order("funcao").order("nome"),
      login.db
        .from("escalas")
        .select("id, data, turno_id, funcionario_id")
        .gte("data", inicio)
        .lte("data", fim),
      login.db.from("folgas_domingo").select(CAMPOS_FOLGA_DOMINGO),
      login.db.from("dias_fechados").select(CAMPOS_DIA_FECHADO),
      // Semanas modelo (montadas à mão): turno de cada pessoa e costumes.
      modelo
        ? login.db
            .from("escalas")
            .select("id, data, turno_id, funcionario_id")
            .gte("data", modelo.inicio)
            .lte("data", modelo.fim)
        : Promise.resolve({ data: [] as Escala[], error: null }),
      login.db.from("ferias").select(CAMPOS_FERIAS),
    ]);
    if (t.error) throw t.error;
    if (f.error) throw f.error;
    if (e.error) throw e.error;
    if (fx.error) throw fx.error;
    folgasFixas = fx.data ?? [];
    if (df.error) throw df.error;
    diasFechados = df.data ?? [];
    if (m.error) throw m.error;
    escalasModelo = m.data ?? [];
    if (fe.error) throw fe.error;
    ferias = fe.data ?? [];
    turnos = t.data ?? [];
    funcionarios = f.data ?? [];
    escalas = e.data ?? [];
  } catch {
    return Response.json(
      { erro: "Não foi possível ler turnos, equipe, folgas fixas e escala no banco." },
      { status: 500 },
    );
  }

  if (turnos.length === 0 || funcionarios.length === 0) {
    return Response.json(
      { erro: "Cadastre turnos e funcionários ativos antes de pedir uma sugestão." },
      { status: 400 },
    );
  }

  try {
    const sugestao = await sugerirEscala({
      regras: REGRAS,
      inicioSemana,
      turnos,
      funcionarios,
      escalas,
      folgasFixas,
      diasFechados,
      escalasModelo,
      ferias,
    });
    return Response.json(sugestao satisfies RespostaSugestao);
  } catch (e) {
    const erro = e instanceof ErroIA ? e.message : "A sugestão da IA falhou. Tente de novo.";
    console.error("[ia] sugestão falhou:", erro);
    return Response.json({ erro }, { status: 502 });
  }
}
