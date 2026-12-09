// The résumés the site offers: the general ones, one per role, each a tab of the "Leo Coleman — Resume Set" doc exported
// as its own PDF (public/assets). The versions written for one employer stay in the doc and are not offered here.
// components/ResumeMenu.astro and the /build header (SiteHeader in components/harness-build/harness-build.jsx) list them.
export const RESUMES = [
  { role: "Applied AI Engineer", href: "/assets/Leo-Coleman-Applied-AI-Engineer.pdf" },
  { role: "Principal AI Architect", href: "/assets/Leo-Coleman-Principal-AI-Architect.pdf" },
  { role: "AI Inference Engineer", href: "/assets/Leo-Coleman-AI-Inference-Engineer.pdf" },
  { role: "Principal Cloud Engineer", href: "/assets/Leo-Coleman-Principal-Cloud-Engineer.pdf" },
] as const;
