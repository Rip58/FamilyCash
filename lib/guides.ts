export interface Guide {
  id: string;
  title: string;
  description: string;
  file: string;
  fileName: string;
  a4File?: string;
}

export const GUIDES: Guide[] = [
  {
    id: "vacaciones-2027",
    title: "Guía de vacaciones 2027",
    description: "Cómo pedir las vacaciones paso a paso, para el móvil",
    file: "/guias/guia-vacaciones-2027.pdf",
    fileName: "Guia-vacaciones-2027.pdf",
    a4File: "/guias/guia-vacaciones-2027-a4.pdf",
  },
];
