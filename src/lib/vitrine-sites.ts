export interface VitrineSite {
  readonly id: string;
  readonly name: string;
  readonly url: string;
  readonly previewImage: string;
  readonly previewAlt: string;
}

export const VITRINE_PREVIEW_WIDTH = 960;
export const VITRINE_PREVIEW_HEIGHT = 540;

export const VITRINE_SITES: readonly VitrineSite[] = [
  {
    id: "monitoramento-valorant",
    name: "Monitoramento Valorant",
    url: "https://monitoramento-valorant.vercel.app",
    previewImage: "/previews/monitoramento-valorant.webp",
    previewAlt: "Pré-visualização do site Monitoramento Valorant",
  },
  {
    id: "livia-fortes",
    name: "Livia Fortes",
    url: "https://livia-fortes.vercel.app",
    previewImage: "/previews/livia-fortes.webp",
    previewAlt: "Pré-visualização do site Livia Fortes",
  },
  {
    id: "mutano_contas",
    name: "Mutano Contas",
    url: "https://mutanocontas.vercel.app",
    previewImage: "/previews/mutano_contas.webp",
    previewAlt: "Pré-visualização do site Mutano Contas",
  },
  {
    id: "portal-vagas",
    name: "Portal de Vagas",
    url: "https://portal-vagas-sand.vercel.app",
    previewImage: "/previews/portal-vagas.webp",
    previewAlt: "Pré-visualização do site Portal de Vagas",
  },
  {
    id: "portfolio",
    name: "Portfólio",
    url: "https://portifolio-joao-carlos.vercel.app",
    previewImage: "/previews/portfolio.webp",
    previewAlt: "Pré-visualização do site Portfólio",
  },
  {
    id: "analise-de-dados-futebol",
    name: "Análise de Dados Futebol",
    url: "https://analisededadosfutebol.vercel.app",
    previewImage: "/previews/analise-de-dados-futebol.webp",
    previewAlt: "Pré-visualização do site Análise de Dados Futebol",
  },
  {
    id: "enviodeemail",
    name: "Envio de E-mail",
    url: "https://enviodeemail.vercel.app",
    previewImage: "/previews/enviodeemail.webp",
    previewAlt: "Pré-visualização do site Envio de E-mail",
  },
  {
    id: "rotina",
    name: "Rotina",
    url: "https://rotina-self.vercel.app",
    previewImage: "/previews/rotina.webp",
    previewAlt: "Pré-visualização do site Rotina",
  },
  {
    id: "mutano-pulse",
    name: "Mutano Pulse",
    url: "https://mutano-pulse.vercel.app",
    previewImage: "/previews/mutano-pulse.webp",
    previewAlt: "Pré-visualização do site Mutano Pulse",
  },
] as const;

export function formatVitrineHost(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
}
