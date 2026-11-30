// Qual unidade este site atende. Cada site na Vercel tem a variável
// NEXT_PUBLIC_UNIDADE ("vila-galvao" ou "centro"); sem ela, vale Vila Galvão.
// O nome (src/config/identidade.ts) e as regras (src/config/regras.ts) seguem a unidade.

export type Unidade = "vila-galvao" | "centro";

export const UNIDADE: Unidade =
  process.env.NEXT_PUBLIC_UNIDADE === "centro" ? "centro" : "vila-galvao";

// Endereço principal de cada site. Os links pessoais da escala usam sempre este
// endereço: os outros endereços da Vercel (de cada publicação) pedem login na Vercel.
const ENDERECOS: Record<Unidade, string> = {
  "vila-galvao": "https://escala-opostinhorestaurante.vercel.app",
  centro: "https://escala-opostinho-centro.vercel.app",
};

export const ENDERECO_SITE = ENDERECOS[UNIDADE];
