import { Button } from '@/components/ui/button';
import { useAccount, useConnect, useDisconnect } from 'wagmi';

export default function WalletConnectButton() {
  const { address, isConnected } = useAccount();
  const { connect, connectors, isPending } = useConnect();
  const { disconnect } = useDisconnect();

  const injectedConnector = connectors[0];

  if (isConnected && address) {
    return (
      <Button variant="outline" onClick={() => disconnect()}>
        {`${address.slice(0, 6)}...${address.slice(-4)}`} Disconnect
      </Button>
    );
  }

  return (
    <Button
      onClick={() => injectedConnector && connect({ connector: injectedConnector })}
      disabled={!injectedConnector || isPending}
    >
      {isPending ? 'Connecting...' : 'Connect Wallet'}
    </Button>
  );
}
