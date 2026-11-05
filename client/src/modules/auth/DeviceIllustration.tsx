export function DeviceIllustration() {
  return <div className="device-art" aria-hidden="true">
    <svg viewBox="0 0 560 300" fill="none">
      <defs>
        <linearGradient id="screen" x1="146" y1="60" x2="420" y2="240" gradientUnits="userSpaceOnUse">
          <stop stopColor="#2477ad" /><stop offset="1" stopColor="#073d6c" />
        </linearGradient>
        <linearGradient id="metal" x1="110" y1="250" x2="400" y2="280" gradientUnits="userSpaceOnUse">
          <stop stopColor="#d8edfc" /><stop offset="1" stopColor="#8db9d9" />
        </linearGradient>
      </defs>
      <ellipse cx="290" cy="271" rx="218" ry="18" fill="#002b50" opacity=".24" />
      <path d="M66 120H112M66 120V208H109M448 112H491V185H464" stroke="#7dbce5" strokeDasharray="4 6" opacity=".5" />
      <circle cx="66" cy="120" r="4" fill="#a9d6f4" /><circle cx="491" cy="185" r="4" fill="#a9d6f4" />
      <rect x="125" y="56" width="294" height="184" rx="12" fill="#d1e8f8" />
      <rect x="133" y="64" width="278" height="168" rx="6" fill="url(#screen)" />
      <path d="M109 240H434L464 258C466 263 460 267 450 267H91C82 267 78 263 82 258L109 240Z" fill="url(#metal)" />
      <path d="M228 241H318L311 250H235L228 241Z" fill="#7fa9c7" />
      <rect x="153" y="84" width="40" height="129" rx="4" fill="#fff" opacity=".08" />
      <rect x="164" y="98" width="18" height="3" rx="1.5" fill="#badcf3" />
      <rect x="164" y="113" width="18" height="3" rx="1.5" fill="#badcf3" opacity=".5" />
      <rect x="164" y="128" width="18" height="3" rx="1.5" fill="#badcf3" opacity=".5" />
      <rect x="211" y="88" width="90" height="5" rx="2.5" fill="#fff" opacity=".9" />
      <rect x="211" y="101" width="138" height="3" rx="1.5" fill="#badcf3" opacity=".5" />
      <rect x="211" y="120" width="52" height="40" rx="5" fill="#fff" opacity=".13" />
      <rect x="274" y="120" width="52" height="40" rx="5" fill="#fff" opacity=".13" />
      <rect x="337" y="120" width="52" height="40" rx="5" fill="#fff" opacity=".13" />
      <path d="M222 140L231 146L249 132M285 140L294 146L312 132M348 140L357 146L375 132" stroke="#b9e4ff" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
      <rect x="211" y="175" width="178" height="5" rx="2.5" fill="#fff" opacity=".13" />
      <rect x="211" y="190" width="146" height="5" rx="2.5" fill="#fff" opacity=".13" />
      <rect x="392" y="139" width="70" height="122" rx="12" fill="#e0effa" transform="rotate(7 392 139)" />
      <rect x="398" y="146" width="58" height="108" rx="8" fill="#0b426c" transform="rotate(7 398 146)" />
      <path d="M418 153L434 155" stroke="#accde3" strokeWidth="3" strokeLinecap="round" />
      <circle cx="422" cy="200" r="15" fill="#fff" opacity=".12" />
      <path d="M414 199L420 205L430 194" stroke="#c9edff" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
      <rect x="73" y="169" width="102" height="62" rx="10" fill="#fff" />
      <circle cx="98" cy="191" r="10" fill="#e8f5fe" />
      <path d="M94 191L97 194L102 188" stroke="#00558c" strokeWidth="2" strokeLinecap="round" />
      <path d="M116 188H158M116 196H146M88 214H158" stroke="#a8c4d8" strokeWidth="3" strokeLinecap="round" />
    </svg>
  </div>;
}
