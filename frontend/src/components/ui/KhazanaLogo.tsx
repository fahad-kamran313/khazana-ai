export function KhazanaLogo() {
  return (
    <div className="inline-flex select-none items-center gap-3">
      {/* Faceted Emerald K + White Geological Pickaxe + Karakoram Peaks SVG */}
      <svg
        viewBox="0 0 68 56"
        className="h-9 w-11 shrink-0 drop-shadow-[0_2px_10px_rgba(67,154,84,0.35)]"
        aria-hidden="true"
      >
        {/* White Pickaxe Handle */}
        <path
          d="M17 34 L34 12 L38.5 15.2 L21.5 37.5 Z"
          fill="#FFFFFF"
        />
        {/* White Pickaxe Collar & Curved Head */}
        <path
          d="M32.5 10.5 L39.5 15.5 L41.5 12.8 L34.5 7.8 Z"
          fill="#E5E7EB"
        />
        <path
          d="M11 9.5 C26 4.5, 45 9.5, 59 26.5 C47 17.5, 34 12.5, 11 9.5 Z"
          fill="#FFFFFF"
        />

        {/* Faceted Emerald-Jade 'K' Vertical Stem */}
        <polygon points="7,20 18,20 18,37 7,48" fill="#3E9B56" />
        <polygon points="7,20 18,28 7,39" fill="#58B970" />
        <polygon points="7,39 18,35 18,45 7,52" fill="#1F5E33" />

        {/* Faceted Emerald-Jade 'K' Diagonal Arm */}
        <polygon points="7,49 41,20 53,20 15,52" fill="#3E9B56" />
        <polygon points="24,34.5 41,20 53,20 33,36" fill="#5DC075" />
        <polygon points="7,49 24,34.5 31,38.5 11,52" fill="#236B3A" />

        {/* Emerald Mountain Base Accent */}
        <polygon points="25,52 34,42 42,52" fill="#236B3A" />

        {/* Crisp White Karakoram Mountain Peaks */}
        <path
          d="M12 52 L27 39 L31.5 43 L39 33 L48 43.5 L51 40.5 L61 52 L54.5 52 L49.5 46 L46.5 48.5 L39 38.5 L37.5 45 L33.5 42 L28.5 46.5 L27 43.5 L18.5 52 Z"
          fill="#FFFFFF"
        />
      </svg>

      {/* Crisp Vertical Divider */}
      <span className="h-8 w-[1.5px] rounded-full bg-white/80" aria-hidden="true" />

      {/* Wordmark + Tagline */}
      <div className="flex flex-col leading-none">
        <div className="text-[20px] font-bold tracking-tight text-white">
          Khazana<span className="text-[#48A85A]">.AI</span>
        </div>
        <div className="mt-1 text-[7.5px] font-medium uppercase tracking-[0.24em] text-zinc-300">
          Explore Pakistan&apos;s Mineral Wealth
        </div>
      </div>
    </div>
  );
}
