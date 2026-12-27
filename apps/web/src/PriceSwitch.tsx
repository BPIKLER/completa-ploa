// SPDX-License-Identifier: AGPL-3.0-only
import {IPCA_SOURCE} from "./monthlyIpca";

export function PriceSwitch({real,onChange}:{real:boolean;onChange:(price:"nominal"|"real")=>void}){
  return <div role="group" aria-label="Base monetária" className="price-switch">
    <button type="button" aria-pressed={!real} onClick={()=>onChange("nominal")}>Valores nominais</button>
    <button type="button" aria-pressed={real} onClick={()=>onChange("real")}>Valores reais · IPCA</button>
  </div>;
}

export function PositionSwitch({month,label,real,onChange}:{month:string;label:string;real:boolean;onChange:(price:"nominal"|"real")=>void}){
  const date=month.slice(5)+"/"+month.slice(0,4);
  return <div className="year-ipca">
    <PriceSwitch real={real} onChange={onChange}/>
    <p>{real?"Só a "+label+" de "+date+" foi convertida para preços de agosto de 2026.":"Valores originais. A correção se aplica à "+label+" de "+date+"."}</p>
    <details><summary>Por que só esse valor?</summary>
      <p>O relatório não indica o mês da lei nem as parcelas mensais da execução. Os percentuais usam os valores originais. <a href={IPCA_SOURCE}>IPCA do IBGE</a></p>
    </details>
  </div>;
}
