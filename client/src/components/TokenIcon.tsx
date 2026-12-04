import { cn } from "@/lib/utils";

interface TokenIconProps {
  symbol: string;
  size?: "sm" | "md" | "lg" | "xl";
  className?: string;
}

const sizeMap = {
  sm: "w-5 h-5",
  md: "w-6 h-6",
  lg: "w-8 h-8",
  xl: "w-12 h-12",
};

/**
 * Official token icons for ETH/WETH/USDC.
 * Other tokens fall back to a colored circle with the first letter.
 */
export default function TokenIcon({ symbol, size = "md", className }: TokenIconProps) {
  const dims = sizeMap[size];
  const s = symbol.toUpperCase();

  // -- ETH / WETH: official Ethereum diamond --
  if (s === "ETH" || s === "WETH") {
    return (
      <div className={cn(dims, "shrink-0 relative", className)} title={symbol}>
        <svg viewBox="0 0 256 417" className="w-full h-full" preserveAspectRatio="xMidYMid">
          <path
            fill="#627EEA"
            d="M127.96 0L125.17 9.5v275.67l2.79 2.79 127.96-75.64L127.96 0z"
          />
          <path
            fill="#627EEA"
            d="M127.96 0L0 212.32l127.96 75.64V0z"
            opacity=".6"
          />
          <path
            fill="#3F5DB5"
            d="M127.96 312.19l-1.56 1.9v98.18l1.56 4.55L256 236.59l-128.04 75.6z"
          />
          <path
            fill="#627EEA"
            d="M127.96 416.82V312.19L0 236.59l127.96 180.23z"
            opacity=".6"
          />
          <path
            fill="#141A45"
            d="M127.96 287.96l127.96-75.64-127.96-58.08v133.72z"
          />
          <path fill="#8C9CD4" d="M0 212.32l127.96 75.64V154.24L0 212.32z" />
        </svg>
        {s === "WETH" && (
          <span className="absolute -bottom-0.5 -right-0.5 text-[8px] font-black bg-white text-[#627EEA] rounded px-0.5 leading-none border border-[#627EEA]">
            W
          </span>
        )}
      </div>
    );
  }

  // -- USDC: blue circle + white dollar sign --
  if (s === "USDC") {
    return (
      <div className={cn(dims, "shrink-0", className)} title="USDC">
        <svg viewBox="0 0 200 200" className="w-full h-full">
          <circle cx="100" cy="100" r="98" fill="#2775CA" />
          <text
            x="100"
            y="138"
            textAnchor="middle"
            fill="#fff"
            fontSize="120"
            fontWeight="bold"
            fontFamily="Arial, sans-serif"
          >
            $
          </text>
        </svg>
      </div>
    );
  }

  // -- STB --
  if (s === "STB") {
    return <FallbackIcon letter="S" bg="bg-emerald-500" size={size} className={className} title={symbol} />;
  }

  // -- GOV --
  if (s === "GOV") {
    return <FallbackIcon letter="G" bg="bg-amber-500" size={size} className={className} title={symbol} />;
  }

  // -- Generic fallback --
  return <FallbackIcon letter={s[0]} bg="bg-gray-500" size={size} className={className} title={symbol} />;
}

/** Colored circle with first letter, for tokens without an official SVG. */
function FallbackIcon({
  letter,
  bg,
  size,
  className,
  title,
}: {
  letter: string;
  bg: string;
  size: "sm" | "md" | "lg" | "xl";
  className?: string;
  title: string;
}) {
  const textSize = size === "xl" ? "text-xl" : size === "lg" ? "text-sm" : size === "md" ? "text-xs" : "text-[10px]";
  return (
    <div
      className={cn(sizeMap[size], "rounded-full flex items-center justify-center shrink-0 text-white font-bold", bg, className)}
      title={title}
    >
      <span className={textSize}>{letter}</span>
    </div>
  );
}
