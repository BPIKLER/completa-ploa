export const DIMENSIONS=[
  {key:"function",label:"Função / área"},
  {key:"subfunction",label:"Subfunção"},
  {key:"economic",label:"Categoria econômica"},
  {key:"nature",label:"Grupo de natureza da despesa"},
  {key:"agency",label:"Órgão"},
  {key:"unit",label:"Unidade orçamentária"},
  {key:"program",label:"Programa"},
  {key:"action",label:"Ação"},
] as const;
export type Dimension=typeof DIMENSIONS[number]["key"];
export type Classifications=Partial<Record<Dimension,string>>;
export const isDimension=(v:string):v is Dimension=>DIMENSIONS.some(d=>d.key===v);
export const isCode=(v:string)=>/^[A-Za-z0-9@._-]{1,32}$/.test(v);
export const dimensionLabel=(v:Dimension)=>DIMENSIONS.find(d=>d.key===v)!.label;
