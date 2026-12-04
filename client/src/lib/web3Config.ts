import { createConfig, createConnector, http, normalizeChainId } from 'wagmi';
import { sepolia } from 'wagmi/chains';
import { getAddress, fallback } from 'viem';

type EthereumProvider = {
  on?: (event: string, listener: (...args: any[]) => void) => void;
  removeListener?: (event: string, listener: (...args: any[]) => void) => void;
  request: (args: { method: string; params?: unknown[] }) => Promise<any>;
};

const injectedConnector = createConnector((config) => {
  let provider: EthereumProvider | undefined;

  const getProvider = async () => {
    if (provider) return provider;
    if (typeof window === 'undefined') return undefined;

    provider = (window as Window & { ethereum?: EthereumProvider }).ethereum;
    return provider;
  };

  const onAccountsChanged = (accounts: string[]) => {
    if (!accounts.length) {
      config.emitter.emit('disconnect');
      return;
    }

    config.emitter.emit('change', {
      accounts: accounts.map((account) => getAddress(account)),
    });
  };

  const onChainChanged = (chainId: string | number) => {
    config.emitter.emit('change', {
      chainId: normalizeChainId(chainId),
    });
  };

  const onDisconnect = () => {
    config.emitter.emit('disconnect');
  };

  return {
    id: 'injected',
    name: 'Browser Wallet',
    type: 'injected' as const,
    async connect() {
      const injectedProvider = await getProvider();
      if (!injectedProvider) {
        throw new Error('No injected wallet found');
      }

      injectedProvider.on?.('accountsChanged', onAccountsChanged);
      injectedProvider.on?.('chainChanged', onChainChanged);
      injectedProvider.on?.('disconnect', onDisconnect);

      const accounts = await injectedProvider.request({ method: 'eth_requestAccounts' });
      const chainId = await injectedProvider.request({ method: 'eth_chainId' });

      return {
        accounts: (accounts as string[]).map((account) => getAddress(account)),
        chainId: normalizeChainId(chainId),
      };
    },
    async disconnect() {
      const injectedProvider = await getProvider();
      injectedProvider?.removeListener?.('accountsChanged', onAccountsChanged);
      injectedProvider?.removeListener?.('chainChanged', onChainChanged);
      injectedProvider?.removeListener?.('disconnect', onDisconnect);
    },
    async getAccounts() {
      const injectedProvider = await getProvider();
      const accounts = await injectedProvider?.request({ method: 'eth_accounts' });
      return ((accounts ?? []) as string[]).map((account) => getAddress(account));
    },
    async getChainId() {
      const injectedProvider = await getProvider();
      const chainId = await injectedProvider?.request({ method: 'eth_chainId' });
      return normalizeChainId(chainId ?? sepolia.id);
    },
    async getProvider() {
      return getProvider();
    },
    async isAuthorized() {
      const accounts = await this.getAccounts();
      return accounts.length > 0;
    },
    onAccountsChanged,
    onChainChanged,
    onDisconnect,
  };
});

export const config = createConfig({
  chains: [sepolia],
  connectors: [injectedConnector],
  transports: {
    [sepolia.id]: fallback([
      http(import.meta.env.VITE_SEPOLIA_RPC_URL || ''),
      http('https://ethereum-sepolia.publicnode.com'),
    ]),
  },
  ssr: false,
  pollingInterval: 30_000,
});
