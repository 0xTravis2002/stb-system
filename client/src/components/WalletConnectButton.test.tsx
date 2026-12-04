import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';

const mockUseAccount = vi.fn();
const mockUseConnect = vi.fn();
const mockUseDisconnect = vi.fn();

vi.mock('wagmi', () => ({
  useAccount: () => mockUseAccount(),
  useConnect: () => mockUseConnect(),
  useDisconnect: () => mockUseDisconnect(),
}));

describe('WalletConnectButton', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('shows connect button when disconnected', async () => {
    mockUseAccount.mockReturnValue({ address: undefined, isConnected: false });
    mockUseConnect.mockReturnValue({ connect: vi.fn(), connectors: [{ id: 'injected' }], isPending: false });
    mockUseDisconnect.mockReturnValue({ disconnect: vi.fn() });

    const { default: WalletConnectButton } = await import('@/components/WalletConnectButton');
    render(<WalletConnectButton />);

    expect(screen.getByText('Connect Wallet')).toBeDefined();
  });

  it('shows disconnect with shortened address when connected', async () => {
    mockUseAccount.mockReturnValue({
      address: '0x1234567890123456789012345678901234567890',
      isConnected: true,
    });
    mockUseConnect.mockReturnValue({ connect: vi.fn(), connectors: [{ id: 'injected' }], isPending: false });
    mockUseDisconnect.mockReturnValue({ disconnect: vi.fn() });

    const { default: WalletConnectButton } = await import('@/components/WalletConnectButton');
    render(<WalletConnectButton />);

    expect(screen.getByText(/0x1234\.\.\.7890.*Disconnect/)).toBeDefined();
  });

  it('shows connecting text when pending', async () => {
    mockUseAccount.mockReturnValue({ address: undefined, isConnected: false });
    mockUseConnect.mockReturnValue({ connect: vi.fn(), connectors: [{ id: 'injected' }], isPending: true });
    mockUseDisconnect.mockReturnValue({ disconnect: vi.fn() });

    const { default: WalletConnectButton } = await import('@/components/WalletConnectButton');
    render(<WalletConnectButton />);

    expect(screen.getByText('Connecting...')).toBeDefined();
  });
});
