/**
 * Endereços de exemplo por CEP, sem serviço externo (spec 027, seção 8).
 * Logradouros públicos conhecidos; o checkout avisa para não usar dados reais.
 */
export interface DemoAddress {
  street: string;
  district: string;
  city: string;
  state: string;
}

export const DEMO_ADDRESSES: Record<string, DemoAddress> = {
  "01310100": {
    street: "Avenida Paulista",
    district: "Bela Vista",
    city: "São Paulo",
    state: "SP",
  },
  "20040002": {
    street: "Avenida Rio Branco",
    district: "Centro",
    city: "Rio de Janeiro",
    state: "RJ",
  },
  "30130010": {
    street: "Praça Sete de Setembro",
    district: "Centro",
    city: "Belo Horizonte",
    state: "MG",
  },
  "40020000": {
    street: "Praça da Sé",
    district: "Sé",
    city: "Salvador",
    state: "BA",
  },
  "70040010": {
    street: "Esplanada dos Ministérios",
    district: "Zona Cívico-Administrativa",
    city: "Brasília",
    state: "DF",
  },
  "80010000": {
    street: "Rua XV de Novembro",
    district: "Centro",
    city: "Curitiba",
    state: "PR",
  },
  "90010000": {
    street: "Rua dos Andradas",
    district: "Centro Histórico",
    city: "Porto Alegre",
    state: "RS",
  },
};

export const SUGGESTED_ZIP_CODE = "01310-100";

export function normalizeZipCode(value: string): string | null {
  const digits = value.replace(/\D/g, "");
  return digits.length === 8 ? digits : null;
}

export function formatZipCode(digits: string): string {
  return `${digits.slice(0, 5)}-${digits.slice(5)}`;
}
