import { useState, useRef, useEffect } from 'react';
import { Link, useLocation } from 'wouter';
import { ChevronLeft, ChevronRight, User } from 'lucide-react';
import { useAccount, useReadContract } from 'wagmi';
import { getContracts, IDENTITY_ATTRIBUTE_ABI, ERC721_ABI, ERC1155_ABI } from '@/lib/contracts';
import './ScrollableNav.css';

interface NavItem {
  label: string;
  href: string;
  active?: boolean;
  highlight?: boolean;
}

interface ScrollableNavProps {
  items: NavItem[];
}

export default function ScrollableNav({ items }: ScrollableNavProps) {
  const [location] = useLocation();
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const [canScrollLeft, setCanScrollLeft] = useState(false);
  const [canScrollRight, setCanScrollRight] = useState(false);

  const checkScroll = () => {
    const container = scrollContainerRef.current;
    if (!container) return;

    setCanScrollLeft(container.scrollLeft > 0);
    setCanScrollRight(
      container.scrollLeft < container.scrollWidth - container.clientWidth
    );
  };

  useEffect(() => {
    const container = scrollContainerRef.current;
    if (!container) return;

    checkScroll();
    container.addEventListener('scroll', checkScroll);
    window.addEventListener('resize', checkScroll);

    return () => {
      container.removeEventListener('scroll', checkScroll);
      window.removeEventListener('resize', checkScroll);
    };
  }, [items]);

  const scroll = (direction: 'left' | 'right') => {
    const container = scrollContainerRef.current;
    if (!container) return;

    const scrollAmount = 200;
    container.scrollBy({
      left: direction === 'left' ? -scrollAmount : scrollAmount,
      behavior: 'smooth',
    });
  };

  return (
    <div className="flex items-center gap-3">
      {/* Left scroll button */}
      <button
        onClick={() => scroll('left')}
        disabled={!canScrollLeft}
        className={`w-6 h-6 rounded-full flex items-center justify-center transition-all ${
          canScrollLeft
            ? 'bg-white shadow-md hover:shadow-lg text-gray-600 hover:text-gray-900'
            : 'bg-gray-100 text-gray-300 cursor-not-allowed'
        }`}
      >
        <ChevronLeft className="w-3 h-3" />
      </button>

      {/* Scrollable container */}
      <div className="relative">
        <div
          ref={scrollContainerRef}
          className="flex items-center gap-1 overflow-x-auto scrollbar-hide px-3 py-1.5 bg-gray-50 rounded-full border border-gray-200"
          style={{
            maxWidth: '400px',
            scrollSnapType: 'x mandatory',
          }}
        >
          {items.map((item) => {
            const isActive = item.active || location === item.href;
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`px-3 py-1 text-xs font-medium rounded-full whitespace-nowrap transition-all scroll-snap-start ${
                  isActive
                    ? 'bg-emerald-500 text-white shadow-md'
                    : item.highlight
                    ? 'text-green-600 hover:text-green-700 hover:bg-green-50'
                    : 'text-gray-600 hover:text-gray-900 hover:bg-gray-100'
                }`}
              >
                {item.label}
              </Link>
            );
          })}

        </div>
      </div>

      {/* Right scroll button */}
      <button
        onClick={() => scroll('right')}
        disabled={!canScrollRight}
        className={`w-6 h-6 rounded-full flex items-center justify-center transition-all ${
          canScrollRight
            ? 'bg-white shadow-md hover:shadow-lg text-gray-600 hover:text-gray-900'
            : 'bg-gray-100 text-gray-300 cursor-not-allowed'
        }`}
      >
        <ChevronRight className="w-3 h-3" />
      </button>

      {/* DID Avatar Button with NFT Support */}
      <DIDAvatarButton />
    </div>
  );
}

// NFT Avatar Button Component
function DIDAvatarButton() {
  const [location] = useLocation();
  const { address } = useAccount();
  const CONTRACTS = getContracts();
  const [avatarUrl, setAvatarUrl] = useState<string | null>(null);

  // Read user avatar info
  const { data: avatarInfo } = useReadContract({
    address: CONTRACTS.IdentityAttribute,
    abi: IDENTITY_ATTRIBUTE_ABI,
    functionName: 'getAvatar',
    args: address ? [address] : undefined,
  });

  // Read NFT tokenURI when avatar is set
  const avatar = avatarInfo as [string, bigint, number, boolean] | undefined;
  const hasAvatar = avatar?.[3] || false;
  const nftContract = avatar?.[0] as `0x${string}` | undefined;
  const tokenId = avatar?.[1];
  const tokenStandard = avatar?.[2]; // 1=ERC721, 2=ERC1155

  // Read tokenURI for ERC721
  const { data: erc721TokenURI } = useReadContract({
    address: nftContract,
    abi: ERC721_ABI,
    functionName: 'tokenURI',
    args: tokenId !== undefined ? [tokenId] : undefined,
    query: { enabled: hasAvatar && tokenStandard === 1 },
  });

  // Read uri for ERC1155
  const { data: erc1155URI } = useReadContract({
    address: nftContract,
    abi: ERC1155_ABI,
    functionName: 'uri',
    args: tokenId !== undefined ? [tokenId] : undefined,
    query: { enabled: hasAvatar && tokenStandard === 2 },
  });

  // Fetch and parse NFT metadata
  useEffect(() => {
    const fetchMetadata = async () => {
      const uri = erc721TokenURI || erc1155URI;
      if (!uri || typeof uri !== 'string') {
        setAvatarUrl(null);
        return;
      }

      try {
        // Handle base64 encoded JSON
        if (uri.startsWith('data:application/json;base64,')) {
          const base64 = uri.split(',')[1];
          const json = JSON.parse(atob(base64));
          if (json.image) {
            setAvatarUrl(json.image);
          }
          return;
        }

        // Handle HTTP/HTTPS URL
        if (uri.startsWith('http://') || uri.startsWith('https://')) {
          const response = await fetch(uri);
          const metadata = await response.json();
          if (metadata.image) {
            setAvatarUrl(metadata.image);
          }
          return;
        }

        // Handle IPFS
        if (uri.startsWith('ipfs://')) {
          const ipfsUrl = uri.replace('ipfs://', 'https://ipfs.io/ipfs/');
          const response = await fetch(ipfsUrl);
          const metadata = await response.json();
          if (metadata.image) {
            const imageUrl = metadata.image.startsWith('ipfs://')
              ? metadata.image.replace('ipfs://', 'https://ipfs.io/ipfs/')
              : metadata.image;
            setAvatarUrl(imageUrl);
          }
          return;
        }
      } catch (error) {
        console.error('Failed to fetch NFT metadata:', error);
        setAvatarUrl(null);
      }
    };

    fetchMetadata();
  }, [erc721TokenURI, erc1155URI]);

  return (
    <Link
      href="/did"
      className={`w-8 h-8 rounded-full flex items-center justify-center transition-all overflow-hidden shadow-md hover:shadow-lg ${
        location === '/did' ? 'ring-2 ring-offset-2 ring-blue-500' : ''
      } ${!hasAvatar ? 'bg-gradient-to-br from-blue-500 to-purple-600 hover:from-blue-600 hover:to-purple-700' : ''}`}
      title="DID管理"
    >
      {avatarUrl ? (
        <img
          src={avatarUrl}
          alt="NFT Avatar"
          className="w-full h-full object-cover"
          onError={() => setAvatarUrl(null)}
        />
      ) : (
        <User className="w-4 h-4 text-white" />
      )}
    </Link>
  );
}
