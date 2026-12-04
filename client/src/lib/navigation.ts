export interface NavItem {
  label: string;
  href: string;
  active?: boolean;
  highlight?: boolean;
}

const ALL_NAV_ITEMS: Omit<NavItem, 'active'>[] = [
  { label: 'Home', href: '/' },
  { label: 'Holder', href: '/holder' },
{ label: 'Issuer', href: '/issuer' },
  { label: 'Admin', href: '/admin' },
  { label: 'Risk', href: '/risk-manager' },
  { label: 'Regulator', href: '/regulator' },
  { label: 'Governance', href: '/governance' },
  { label: 'Mining', href: '/liquidity-mining', highlight: true },
];

export function getNavItems(activeHref: string): NavItem[] {
  return ALL_NAV_ITEMS.map((item) => ({
    ...item,
    active: item.href === activeHref,
  }));
}
