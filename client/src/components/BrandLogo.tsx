type BrandLogoProps = {
  className?: string;
  decorative?: boolean;
};

const LOGO_URL = "/manus-storage/exam-corrector-logo_b665747e.png";

export function BrandLogo({ className = "", decorative = false }: BrandLogoProps) {
  return (
    <img
      className={`brand-logo ${className}`}
      src={LOGO_URL}
      alt={decorative ? "" : "Exam Corrector logo"}
      aria-hidden={decorative || undefined}
    />
  );
}

export { LOGO_URL };
