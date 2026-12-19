"use client";

// Barra que fica parada no topo da tela ao rolar (aba Folgas): mostra a semana
// (ou o mês) e os botões de anterior e próxima. Na aba Folgas o cabeçalho do site
// sobe junto com a tela (veja src/components/Cabecalho.tsx), e só esta barra fica.

export function BarraFixa({
  rotulo,
  textoAnterior,
  textoProxima,
  nomeAnterior,
  nomeProxima,
  onAnterior,
  onProxima,
  anteriorDesabilitado,
  proximaDesabilitado,
  dicaAnterior,
}: {
  rotulo: string;
  textoAnterior: string; // "Anterior"
  textoProxima: string; // "Próxima" ou "Próximo"
  nomeAnterior: string; // nome para leitor de tela, ex.: "Semana anterior"
  nomeProxima: string; // ex.: "Próxima semana"
  onAnterior: () => void;
  onProxima: () => void;
  anteriorDesabilitado?: boolean;
  proximaDesabilitado?: boolean;
  dicaAnterior?: string;
}) {
  return (
    <div
      className="sticky top-0 z-10 -mx-4 grid grid-cols-[auto_1fr_auto] items-center gap-2 border-b border-[color:var(--cor-borda)] px-4 py-2 shadow-sm"
      style={{ background: "var(--cor-secundaria)" }}
    >
      <button
        type="button"
        className="botao-secundario min-h-[48px] whitespace-nowrap px-2 text-sm! tracking-normal!"
        onClick={onAnterior}
        disabled={anteriorDesabilitado}
        aria-label={nomeAnterior}
        title={dicaAnterior}
      >
        ◀<span className="hidden min-[360px]:inline"> {textoAnterior}</span>
      </button>
      <p className="titulo text-center text-lg leading-tight" aria-live="polite">
        {rotulo}
      </p>
      <button
        type="button"
        className="botao-secundario min-h-[48px] whitespace-nowrap px-2 text-sm! tracking-normal!"
        onClick={onProxima}
        disabled={proximaDesabilitado}
        aria-label={nomeProxima}
      >
        <span className="hidden min-[360px]:inline">{textoProxima} </span>▶
      </button>
    </div>
  );
}
