import { Construction, CornerDownRight } from "lucide-react";

export default function WorkspacePlaceholder({
  index,
  label,
  detail,
}: {
  index: string;
  label: string;
  detail: string;
}) {
  return (
    <section className="placeholder-page">
      <div className="page-kicker"><span>{index}</span><i /> In construction</div>
      <div className="placeholder-grid-card">
        <div className="placeholder-icon"><Construction size={32} /></div>
        <p className="eyebrow">Next workflow module</p>
        <h1>{label}</h1>
        <p>{detail}</p>
        <div className="placeholder-note"><CornerDownRight size={16} /> This route is protected by the local simulated teacher session.</div>
      </div>
    </section>
  );
}
