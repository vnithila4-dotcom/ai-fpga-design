export function Logo({ size = 18 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden>
      <rect x="5" y="5" width="14" height="14" rx="2" stroke="#3ddc97" strokeWidth="1.6" />
      <path d="M9 9h3v3h3" stroke="#3ddc97" strokeWidth="1.6" strokeLinejoin="round" />
      {[8, 12, 16].map((p) => (<g key={p}><path d={`M${p} 2.5V5`} stroke="#3ddc97" strokeWidth="1.4" /><path d={`M${p} 19v2.5`} stroke="#3ddc97" strokeWidth="1.4" /><path d={`M2.5 ${p}H5`} stroke="#3ddc97" strokeWidth="1.4" /><path d={`M19 ${p}h2.5`} stroke="#3ddc97" strokeWidth="1.4" /></g>))}
    </svg>
  );
}
