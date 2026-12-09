import type { LabDataset } from "@/lib/labDataset";

export function SourcesTab({ data }: { data: LabDataset }) {
  return (
    <section className="card">
      <header className="card-head">
        <div>
          <h2>Parâmetros e Fontes</h2>
          <p>Separação explícita entre fonte pública, benchmark de mercado e hipótese do modelo.</p>
        </div>
      </header>

      <div className="table-scroll">
        <table className="quant-table">
          <thead>
            <tr>
              <th>Parâmetro</th>
              <th className="align-left">Valor usado</th>
              <th className="align-left">Fonte</th>
              <th>Natureza</th>
            </tr>
          </thead>
          <tbody>
            {data.sources.map((s) => (
              <tr key={s.param}>
                <td className="align-left">{s.param}</td>
                <td className="align-left">{s.value}</td>
                <td className="align-left">
                  {s.url ? (
                    <a href={s.url} target="_blank" rel="noreferrer">
                      {s.source}
                    </a>
                  ) : (
                    s.source
                  )}
                </td>
                <td>
                  <span
                    className={`badge ${
                      s.nature === "fonte" ? "badge-pos" : s.nature === "hipótese" ? "badge-warn" : "badge-mut"
                    }`}
                  >
                    {s.nature}
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
