import { useState } from "react";
import { Link } from "wouter";
import { Card, CardContent } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Shield,
  Settings,
  TrendingUp,
  Gavel,
  Wrench,
  Sprout,
  User,
  ArrowLeftRight,
  Coins,
  Scale,
  ShieldCheck,
  Landmark,
  ArrowRight,
  Info,
} from "lucide-react";

type Console = {
  title: string;
  description: string;
  icon: typeof Shield;
  iconBg: string;
  iconColor: string;
  href: string;
  intro: string;
  steps: string[];
};

export default function Home() {
  const features = [
    {
      title: "Over-Collateralized Minting",
      description:
        "Mint STB by depositing USDC or ETH worth more than the STB you create. A collateral ratio guarantees every STB is over-backed.",
      icon: Coins,
      iconBg: "bg-blue-100",
      iconColor: "text-blue-600",
    },
    {
      title: "Governance Token Quota",
      description:
        "Minting STB requires staking GOV tokens. Your governance quota caps how much you can mint, keeping issuance firmly backed.",
      icon: Scale,
      iconBg: "bg-emerald-100",
      iconColor: "text-emerald-600",
    },
    {
      title: "Automated Risk Control",
      description:
        "Collateral ratios are monitored on-chain. Undercollateralized positions are liquidated automatically to protect the peg.",
      icon: ShieldCheck,
      iconBg: "bg-orange-100",
      iconColor: "text-orange-600",
    },
    {
      title: "On-chain Governance",
      description:
        "GOV holders propose and vote on protocol parameters through a Governor and Timelock, with DID-based identity and credentials.",
      icon: Landmark,
      iconBg: "bg-purple-100",
      iconColor: "text-purple-600",
    },
  ];

  const consoles: Console[] = [
    {
      title: "Holder Console",
      description: "Manage assets and track rewards.",
      icon: Shield,
      iconBg: "bg-emerald-100",
      iconColor: "text-emerald-600",
      href: "/holder",
      intro:
        "Your personal dashboard for the STB stablecoin. Track your STB balance, view your collateral, and claim rewards in one place.",
      steps: [
        "Connect your wallet to load your on-chain positions.",
        "Review your STB balance and deposited collateral.",
        "Claim accumulated GOV rewards and monitor earnings.",
      ],
    },
    {
      title: "Issuer Console",
      description: "Mint and redeem stablecoins.",
      icon: Settings,
      iconBg: "bg-blue-100",
      iconColor: "text-blue-600",
      href: "/issuer",
      intro:
        "The core of the system. Deposit USDC or ETH as collateral to mint STB, or burn STB to redeem your collateral back.",
      steps: [
        "Connect your wallet and ensure you hold USDC or ETH.",
        "Approve the collateral token for the protocol.",
        "Enter an amount to mint STB, or switch to redeem to burn STB and withdraw collateral.",
      ],
    },
    {
      title: "Risk Manager Console",
      description: "Monitor system stability and collateral ratios.",
      icon: TrendingUp,
      iconBg: "bg-orange-100",
      iconColor: "text-orange-600",
      href: "/risk-manager",
      intro:
        "Monitors the health of the entire system in real time. Track the global collateral ratio and liquidate positions that fall below the threshold.",
      steps: [
        "View the global collateral ratio and system statistics.",
        "Identify undercollateralized positions at risk.",
        "Run auto-liquidation to protect the $1 peg.",
      ],
    },
    {
      title: "Regulator Console",
      description: "Access compliance data and reports.",
      icon: Gavel,
      iconBg: "bg-red-100",
      iconColor: "text-red-600",
      href: "/regulator",
      intro:
        "A compliance view of the protocol. Inspect on-chain identity credentials and audit reports for regulatory oversight.",
      steps: [
        "Review compliance reports and system audit data.",
        "Verify DID-based credentials such as KYC and credit.",
        "Inspect credential validity and status.",
      ],
    },
    {
      title: "System Admin Console",
      description: "Configure parameters and govern the protocol.",
      icon: Wrench,
      iconBg: "bg-amber-100",
      iconColor: "text-amber-600",
      href: "/admin",
      intro:
        "Configure protocol parameters and manage governance. Adjust the collateral ratio, fees, and other settings through proposals.",
      steps: [
        "Review the current protocol parameters.",
        "Propose changes via the Governor and Timelock.",
        "Execute approved governance actions.",
      ],
    },
    {
      title: "Swap",
      description: "Exchange ETH, USDC, and STB tokens with Uniswap V3.",
      icon: ArrowLeftRight,
      iconBg: "bg-cyan-100",
      iconColor: "text-cyan-600",
      href: "/swap",
      intro:
        "Exchange ETH, USDC, and STB through Uniswap V3 with optimal routing and fees.",
      steps: [
        "Pick a token pair and enter an amount.",
        "Review the quoted price, path, and fee.",
        "Confirm to execute the swap.",
      ],
    },
    {
      title: "Liquidity Mining",
      description: "Stake LP tokens and earn GOV rewards.",
      icon: Sprout,
      iconBg: "bg-green-100",
      iconColor: "text-green-600",
      href: "/liquidity-mining",
      intro:
        "Earn GOV rewards by staking your Uniswap V3 liquidity position NFT into the mining pool.",
      steps: [
        "Provide liquidity on Uniswap V3 to receive an NFT position.",
        "Stake your position NFT in the mining pool.",
        "Claim your GOV rewards as they accrue.",
      ],
    },
    {
      title: "DID Profile",
      description: "Manage your decentralized identity and credentials.",
      icon: User,
      iconBg: "bg-violet-100",
      iconColor: "text-violet-600",
      href: "/did",
      intro:
        "Manage your decentralized identity and verifiable credentials, including KYC, credit, and governance attributes.",
      steps: [
        "View or create your decentralized identity.",
        "Apply for verifiable credentials.",
        "Manage credential status and expiry.",
      ],
    },
  ];

  const [openModule, setOpenModule] = useState<Console | null>(null);

  return (
    <div className="min-h-screen flex flex-col bg-gray-50">
      {/* Header */}
      <header className="bg-white border-b border-gray-100 px-6 py-4">
        <div className="max-w-7xl mx-auto flex items-center justify-between">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 bg-blue-600 rounded-lg flex items-center justify-center">
              <span className="text-white font-bold text-sm">$</span>
            </div>
            <span className="text-xl font-semibold text-gray-900">
              <span className="font-bold">STB</span> Stablecoin System
            </span>
          </div>
          <span className="hidden sm:inline-flex items-center gap-1.5 text-xs font-medium text-gray-500 bg-gray-100 rounded-full px-3 py-1">
            <span className="w-2 h-2 bg-emerald-500 rounded-full" />
            Sepolia Testnet
          </span>
        </div>
      </header>

      {/* Hero */}
      <section className="relative overflow-hidden bg-gradient-to-b from-blue-600 via-blue-500 to-cyan-400">
        <div className="relative z-10 max-w-5xl mx-auto px-6 py-20 md:py-28 text-center">
          <h1 className="text-4xl md:text-5xl lg:text-6xl font-bold text-white leading-tight text-balance">
            Over-Collateralized Stablecoin Issuance and
            <br />
            Risk Control System
          </h1>
          <p className="mt-6 text-lg md:text-xl text-white/85 max-w-3xl mx-auto text-pretty">
            STB is a decentralized stablecoin pegged to $1, combining
            over-collateralization with governance-token quota and DID credit
            tiers. Mint against USDC or ETH, let the protocol auto-manage risk,
            and shape its future through on-chain governance.
          </p>

          {/* Key stats */}
          <div className="mt-10 flex flex-wrap justify-center gap-3">
            {["$1.00 peg", "150% collateral ratio", "Uniswap V3 liquidity"].map(
              (stat) => (
                <span
                  key={stat}
                  className="rounded-full bg-white/15 backdrop-blur px-4 py-2 text-sm font-medium text-white border border-white/20"
                >
                  {stat}
                </span>
              )
            )}
          </div>

          {/* CTAs */}
          <div className="mt-10 flex flex-wrap justify-center gap-4">
            <Link
              href="/holder"
              className="inline-flex items-center gap-2 rounded-lg bg-white text-blue-700 font-semibold px-6 py-3 shadow-sm hover:bg-blue-50 transition-colors"
            >
              Mint STB <ArrowRight className="w-4 h-4" />
            </Link>
            <Link
              href="/swap"
              className="inline-flex items-center gap-2 rounded-lg border border-white/30 text-white font-semibold px-6 py-3 hover:bg-white/10 transition-colors"
            >
              Start Swapping
            </Link>
          </div>
        </div>
      </section>

      {/* How it works */}
      <section className="max-w-7xl mx-auto px-6 py-16 md:py-20">
        <div className="text-center mb-12">
          <h2 className="text-3xl md:text-4xl font-bold text-gray-900">
            How it works
          </h2>
          <p className="mt-3 text-gray-500 max-w-2xl mx-auto">
            An over-collateralized design: every STB is backed by more than $1
            of collateral, while GOV quotas and DID credit tiers tune risk per
            user.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
          {features.map((feature) => (
            <Card
              key={feature.title}
              className="bg-white border-gray-100 shadow-sm h-full"
            >
              <CardContent className="p-6">
                <div
                  className={`w-12 h-12 ${feature.iconBg} rounded-xl flex items-center justify-center mb-4`}
                >
                  <feature.icon className={`w-6 h-6 ${feature.iconColor}`} />
                </div>
                <h3 className="text-base font-semibold text-gray-900 mb-2">
                  {feature.title}
                </h3>
                <p className="text-sm text-gray-500 leading-relaxed">
                  {feature.description}
                </p>
              </CardContent>
            </Card>
          ))}
        </div>
      </section>

      {/* Explore the system */}
      <section className="max-w-7xl mx-auto px-6 pb-20">
        <div className="text-center mb-12">
          <h2 className="text-3xl md:text-4xl font-bold text-gray-900">
            Explore the system
          </h2>
          <p className="mt-3 text-gray-500 max-w-2xl mx-auto">
            Jump into a console tailored to each role in the protocol. Click the
            info icon to learn what each module does.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 md:gap-5">
          {consoles.map((console) => (
            <div key={console.title} className="relative">
              <Link href={console.href} className="block h-full">
                <Card className="bg-white hover:shadow-lg transition-shadow duration-200 cursor-pointer h-full">
                  <CardContent className="p-6">
                    <div
                      className={`w-12 h-12 ${console.iconBg} rounded-xl flex items-center justify-center mb-4`}
                    >
                      <console.icon
                        className={`w-6 h-6 ${console.iconColor}`}
                      />
                    </div>
                    <h3 className="text-base font-semibold text-gray-900 mb-2">
                      {console.title}
                    </h3>
                    <p className="text-sm text-gray-500">
                      {console.description}
                    </p>
                  </CardContent>
                </Card>
              </Link>
              <button
                onClick={() => setOpenModule(console)}
                className="absolute top-3 right-3 rounded-full p-1.5 text-gray-400 hover:text-gray-700 hover:bg-gray-100 transition-colors"
                aria-label={`About ${console.title}`}
              >
                <Info className="w-4 h-4" />
              </button>
            </div>
          ))}
        </div>
      </section>

      {/* Module guide dialog */}
      <Dialog
        open={openModule !== null}
        onOpenChange={(open) => {
          if (!open) setOpenModule(null);
        }}
      >
        <DialogContent className="sm:max-w-md">
          {openModule && (
            <>
              <DialogHeader>
                <DialogTitle className="flex items-center gap-3 text-left">
                  <span
                    className={`w-9 h-9 ${openModule.iconBg} rounded-lg flex items-center justify-center shrink-0`}
                  >
                    <openModule.icon
                      className={`w-5 h-5 ${openModule.iconColor}`}
                    />
                  </span>
                  <span>{openModule.title}</span>
                </DialogTitle>
                <DialogDescription className="text-left pt-2">
                  {openModule.intro}
                </DialogDescription>
              </DialogHeader>

              <div className="pt-2">
                <h4 className="text-sm font-semibold text-gray-900 mb-3">
                  How to use
                </h4>
                <ol className="space-y-3">
                  {openModule.steps.map((step, i) => (
                    <li key={i} className="flex gap-3 text-sm text-gray-600">
                      <span className="w-5 h-5 rounded-full bg-blue-100 text-blue-700 text-xs font-semibold flex items-center justify-center shrink-0 mt-0.5">
                        {i + 1}
                      </span>
                      <span>{step}</span>
                    </li>
                  ))}
                </ol>
              </div>

              <DialogFooter className="pt-2">
                <Link
                  href={openModule.href}
                  onClick={() => setOpenModule(null)}
                  className="inline-flex items-center gap-2 rounded-lg bg-blue-600 text-white font-semibold px-4 py-2 text-sm hover:bg-blue-700 transition-colors"
                >
                  Open console <ArrowRight className="w-4 h-4" />
                </Link>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
