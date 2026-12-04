import { useState, useEffect } from 'react';
import { useAccount, useReadContract, useWriteContract, useWaitForTransactionReceipt, usePublicClient } from 'wagmi';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import ScrollableNav from '@/components/ScrollableNav';
import PageGuide from '@/components/PageGuide';
import { getContracts, DID_REGISTRY_ABI, VERIFIABLE_CREDENTIAL_ABI, IDENTITY_ATTRIBUTE_ABI, ERC721_ABI, ERC1155_ABI } from '@/lib/contracts';
import { getNavItems } from '@/lib/navigation';
import { User, Shield, Award, Key, FileText, Lock, Unlock, CheckCircle, XCircle, Image, Trash2 } from 'lucide-react';
import { isAddress } from 'viem';
import { toast } from 'sonner';

const LEVEL_THRESHOLDS = [0, 5, 15, 30, 50, 75, 105, 140, 180, 225];

export default function DIDProfile() {
  const { address } = useAccount();
  const contracts = getContracts();
  const publicClient = usePublicClient();

  // State
  const [publicKeys, setPublicKeys] = useState<string[]>(['']);
  const [services, setServices] = useState<string[]>(['']);
  const [attributeKey, setAttributeKey] = useState('');
  const [attributeValue, setAttributeValue] = useState('');
  const [attributePublic, setAttributePublic] = useState(false);

  // NFT Avatar state
  const [nftContract, setNftContract] = useState('');
  const [nftTokenId, setNftTokenId] = useState('');
  const [nftStandard, setNftStandard] = useState<'721' | '1155'>('721');
  const [avatarPreview, setAvatarPreview] = useState<string | null>(null);

  // Read contract hooks
  const { data: isRegistered, refetch: refetchIsRegistered } = useReadContract({
    address: contracts.DIDRegistry,
    abi: DID_REGISTRY_ABI,
    functionName: 'isDIDRegistered',
    args: address ? [address] : undefined,
  });

  const { data: didDocument } = useReadContract({
    address: contracts.DIDRegistry,
    abi: DID_REGISTRY_ABI,
    functionName: 'getDIDDocument',
    args: address ? [address] : undefined,
  });

  const { data: didLevel, refetch: refetchDidLevel } = useReadContract({
    address: contracts.DIDRegistry,
    abi: DID_REGISTRY_ABI,
    functionName: 'getDIDLevel',
    args: address ? [address] : undefined,
  });

  const { data: reputation } = useReadContract({
    address: contracts.DIDRegistry,
    abi: DID_REGISTRY_ABI,
    functionName: 'getReputation',
    args: address ? [address] : undefined,
  });

  const { data: behaviorScore } = useReadContract({
    address: contracts.DIDRegistry,
    abi: DID_REGISTRY_ABI,
    functionName: 'behaviorScore',
    args: address ? [address] : undefined,
  });

  const { data: userCredentials } = useReadContract({
    address: contracts.VerifiableCredential,
    abi: VERIFIABLE_CREDENTIAL_ABI,
    functionName: 'getUserCredentials',
    args: address ? [address] : undefined,
  });

  const { data: attributeKeys, refetch: refetchAttributeKeys } = useReadContract({
    address: contracts.IdentityAttribute,
    abi: IDENTITY_ATTRIBUTE_ABI,
    functionName: 'getUserAttributeKeys',
    args: address ? [address] : undefined,
  });

  // Read public attribute keys for visibility display
  const { data: publicAttributeKeys, refetch: refetchPublicKeys } = useReadContract({
    address: contracts.IdentityAttribute,
    abi: IDENTITY_ATTRIBUTE_ABI,
    functionName: 'getPublicAttributeKeys',
    args: address ? [address] : undefined,
  });

  const publicKeysSet = new Set((publicAttributeKeys as string[]) || []);

  // Read user avatar info
  const { data: avatarInfo, refetch: refetchAvatar } = useReadContract({
    address: contracts.IdentityAttribute,
    abi: IDENTITY_ATTRIBUTE_ABI,
    functionName: 'getAvatar',
    args: address ? [address] : undefined,
  });

  const avatar = avatarInfo as [string, bigint, number, boolean] | undefined;
  const hasAvatar = avatar?.[3] || false;
  const currentAvatarContract = avatar?.[0];
  const currentAvatarTokenId = avatar?.[1];

  // Behavior score → level progress
  const currentLevel = didLevel ? Number(didLevel) : 1;
  const currentScore = behaviorScore ? Number(behaviorScore) : 0;
  const levelIndex = Math.min(Math.max(currentLevel, 1), 10) - 1;
  const isMaxLevel = currentLevel >= 10;
  const currentThreshold = LEVEL_THRESHOLDS[levelIndex];
  const nextThreshold = isMaxLevel ? currentThreshold : LEVEL_THRESHOLDS[levelIndex + 1];
  const levelProgress = isMaxLevel
    ? 100
    : Math.min(100, Math.max(0, Math.round(((currentScore - currentThreshold) / (nextThreshold - currentThreshold)) * 100)));
  const scoreToNext = isMaxLevel ? 0 : Math.max(0, nextThreshold - currentScore);

  // Write contract hooks
  const { data: registerTxHash, writeContract: writeRegister, error: registerError } = useWriteContract();
  const { isSuccess: isRegisterSuccess, error: registerReceiptError } = useWaitForTransactionReceipt({
    hash: registerTxHash,
  });

  const { data: setAttributeTxHash, writeContract: writeSetAttribute, error: setAttrError } = useWriteContract();
  const { isSuccess: isSetAttributeSuccess, error: setAttrReceiptError } = useWaitForTransactionReceipt({
    hash: setAttributeTxHash,
  });

  // NFT Avatar write hooks
  const { data: setAvatarTxHash, writeContract: writeSetAvatar, error: setAvatarError } = useWriteContract();
  const { isSuccess: isSetAvatarSuccess, error: setAvatarReceiptError } = useWaitForTransactionReceipt({
    hash: setAvatarTxHash,
  });

  const { data: removeAvatarTxHash, writeContract: writeRemoveAvatar, error: removeAvatarError } = useWriteContract();
  const { isSuccess: isRemoveAvatarSuccess, error: removeAvatarReceiptError } = useWaitForTransactionReceipt({
    hash: removeAvatarTxHash,
  });

  // Error handling via wagmi hook state
  useEffect(() => {
    const err = registerError || registerReceiptError;
    if (err) toast.error((err as any)?.shortMessage || (err as any)?.message || 'DID registration failed');
  }, [registerError, registerReceiptError]);

  useEffect(() => {
    const err = setAttrError || setAttrReceiptError;
    if (err) toast.error((err as any)?.shortMessage || (err as any)?.message || 'Failed to set attribute');
  }, [setAttrError, setAttrReceiptError]);

  useEffect(() => {
    const err = setAvatarError || setAvatarReceiptError;
    if (err) toast.error((err as any)?.shortMessage || (err as any)?.message || 'Failed to set avatar');
  }, [setAvatarError, setAvatarReceiptError]);

  useEffect(() => {
    const err = removeAvatarError || removeAvatarReceiptError;
    if (err) toast.error((err as any)?.shortMessage || (err as any)?.message || 'Failed to remove avatar');
  }, [removeAvatarError, removeAvatarReceiptError]);

  // Refetch data after successful transactions
  useEffect(() => {
    if (isRegisterSuccess) {
      toast.success('DID registered successfully!');
      refetchIsRegistered();
      refetchDidLevel();
    }
  }, [isRegisterSuccess, refetchIsRegistered, refetchDidLevel]);

  useEffect(() => {
    if (isSetAttributeSuccess) {
      toast.success('Attribute set successfully!');
      setAttributeKey('');
      setAttributeValue('');
      refetchAttributeKeys();
      refetchPublicKeys();
    }
  }, [isSetAttributeSuccess, refetchAttributeKeys, refetchPublicKeys]);

  useEffect(() => {
    if (isSetAvatarSuccess) {
      toast.success('Avatar set successfully!');
      refetchAvatar();
    }
  }, [isSetAvatarSuccess, refetchAvatar]);

  useEffect(() => {
    if (isRemoveAvatarSuccess) {
      toast.success('Avatar removed!');
      refetchAvatar();
    }
  }, [isRemoveAvatarSuccess, refetchAvatar]);

  // Generate DID
  const generateDID = () => {
    if (!address) return 'did:stb:0x0000000000000000000000000000000000000000';
    return `did:stb:${address}`;
  };

  // Register DID
  const handleRegister = () => {
    if (!address) return;
    const validPublicKeys = publicKeys.filter(k => k.trim() !== '');
    const validServices = services.filter(s => s.trim() !== '');
    
    writeRegister({
      address: contracts.DIDRegistry,
      abi: DID_REGISTRY_ABI,
      functionName: 'registerDID',
      args: [validPublicKeys, validServices],
    });
  };

  // Set Attribute
  const handleSetAttribute = () => {
    if (!address || !attributeKey || !attributeValue) return;

    const valueBytes = new TextEncoder().encode(attributeValue);
    const valueHex = '0x' + Array.from(valueBytes).map(b => b.toString(16).padStart(2, '0')).join('');

    writeSetAttribute({
      address: contracts.IdentityAttribute,
      abi: IDENTITY_ATTRIBUTE_ABI,
      functionName: 'setAttribute',
      args: [attributeKey, valueHex as `0x${string}`, attributePublic],
    });
  };

  // Set NFT Avatar
  const handleSetAvatar = () => {
    if (!address || !nftContract || !nftTokenId) return;

    const tokenId = BigInt(nftTokenId);
    const standard = nftStandard === '721' ? 1 : 2;

    writeSetAvatar({
      address: contracts.IdentityAttribute,
      abi: IDENTITY_ATTRIBUTE_ABI,
      functionName: 'setAvatar',
      args: [nftContract as `0x${string}`, tokenId, standard],
    });
  };

  // Remove NFT Avatar
  const handleRemoveAvatar = () => {
    if (!address) return;

    writeRemoveAvatar({
      address: contracts.IdentityAttribute,
      abi: IDENTITY_ATTRIBUTE_ABI,
      functionName: 'removeAvatar',
      args: [],
    });
  };

  // Preview NFT (fetch metadata)
  const handlePreviewNFT = async () => {
    if (!nftContract || !nftTokenId) return;

    try {
      const tokenId = BigInt(nftTokenId);

      // Read tokenURI based on standard
      let uri: string | undefined;
      if (nftStandard === '721') {
        uri = await publicClient?.readContract({
          address: nftContract as `0x${string}`,
          abi: ERC721_ABI,
          functionName: 'tokenURI',
          args: [tokenId],
        });
      } else {
        uri = await publicClient?.readContract({
          address: nftContract as `0x${string}`,
          abi: ERC1155_ABI,
          functionName: 'uri',
          args: [tokenId],
        });
      }

      if (!uri) {
        setAvatarPreview(null);
        return;
      }

      // Handle base64 encoded JSON
      if (uri.startsWith('data:application/json;base64,')) {
        const base64 = uri.split(',')[1];
        const json = JSON.parse(atob(base64));
        if (json.image) {
          setAvatarPreview(json.image);
        }
        return;
      }

      // Handle HTTP/HTTPS URL
      if (uri.startsWith('http://') || uri.startsWith('https://')) {
        const response = await fetch(uri);
        const metadata = await response.json();
        if (metadata.image) {
          setAvatarPreview(metadata.image);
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
          setAvatarPreview(imageUrl);
        }
        return;
      }
    } catch (error) {
      console.error('Failed to preview NFT:', error);
      setAvatarPreview(null);
    }
  };

  // Add public key input
  const addPublicKey = () => {
    setPublicKeys([...publicKeys, '']);
  };

  // Add service input
  const addService = () => {
    setServices([...services, '']);
  };

  return (
    <div className="min-h-screen bg-gradient-to-br from-gray-50 to-gray-100">
      <PageGuide
        title="DID Profile"
        description="Manage your decentralized identity and verifiable credentials."
        features={[
          "View or create your decentralized identity",
          "Apply for KYC, credit, qualification and other credentials",
          "Manage credential status and expiry",
          "Set an NFT avatar",
        ]}
        notes={[
          "Credentials expire — renew them regularly",
          "Some credentials must be issued by the regulator",
        ]}
      />
      {/* Header */}
      <header className="bg-white border-b border-gray-200 shadow-sm">
        <div className="flex items-center justify-between max-w-7xl mx-auto px-4 py-4">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 bg-violet-600 rounded-lg flex items-center justify-center">
              <User className="w-6 h-6 text-white" />
            </div>
            <div>
              <span className="text-2xl font-bold text-gray-900">DID</span>
              <p className="text-xs text-gray-500">Decentralized Identity</p>
            </div>
          </div>
          <ScrollableNav items={getNavItems('/did')} />
        </div>
      </header>

      <main className="max-w-7xl mx-auto px-4 py-8">
        {/* DID Info Card */}
        <Card className="mb-6">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <User className="w-5 h-5" />
              Your DID Identity
            </CardTitle>
            <CardDescription>Your decentralized identity on the STB network</CardDescription>
          </CardHeader>
          <CardContent>
            <div className="space-y-4">
              <div>
                <label className="text-sm font-medium text-gray-700">DID Identifier</label>
                <div className="mt-1 p-3 bg-gray-50 rounded-lg font-mono text-sm break-all">
                  {generateDID()}
                </div>
              </div>

              <div className="grid grid-cols-3 gap-4">
                <div>
                  <label className="text-sm font-medium text-gray-700">Status</label>
                  <div className="mt-1">
                    {isRegistered ? (
                      <Badge className="bg-green-600">Registered</Badge>
                    ) : (
                      <Badge variant="outline">Not Registered</Badge>
                    )}
                  </div>
                </div>
                <div>
                  <label className="text-sm font-medium text-gray-700">Level</label>
                  <div className="mt-1">
                    <Badge variant="secondary">Level {didLevel?.toString() || '1'}</Badge>
                  </div>
                </div>
                <div>
                  <label className="text-sm font-medium text-gray-700">Reputation</label>
                  <div className="mt-1">
                    <Badge variant="outline">{reputation?.toString() || '0'} pts</Badge>
                  </div>
                </div>
              </div>

              {/* Behavior Score & Level-up Progress */}
              <div className="pt-4 border-t border-gray-100">
                <div className="flex justify-between items-center text-sm mb-1.5">
                  <span className="font-medium text-gray-700">行为积分 (Behavior Score)</span>
                  <span className="font-mono text-gray-600">{currentScore} / {isMaxLevel ? currentThreshold : nextThreshold} pts</span>
                </div>
                <div className="w-full bg-gray-200 rounded-full h-2.5 overflow-hidden">
                  <div
                    className="bg-violet-600 h-2.5 rounded-full transition-all duration-500"
                    style={{ width: `${levelProgress}%` }}
                  />
                </div>
                <p className="text-xs text-gray-500 mt-1.5">
                  {isMaxLevel
                    ? '已满级 (Level 10)'
                    : `距离 Level ${currentLevel + 1} 还差 ${scoreToNext} 分`}
                </p>
              </div>
            </div>
          </CardContent>
        </Card>

        {!isRegistered ? (
          /* Registration Form */
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Shield className="w-5 h-5" />
                Register Your DID
              </CardTitle>
              <CardDescription>Create your decentralized identity on the blockchain</CardDescription>
            </CardHeader>
            <CardContent>
              <div className="space-y-4">
                <div>
                  <label className="text-sm font-medium text-gray-700 mb-2 block">Public Keys</label>
                  {publicKeys.map((key, index) => (
                    <div key={index} className="flex gap-2 mb-2">
                      <Input
                        placeholder="Enter public key"
                        value={key}
                        onChange={(e) => {
                          const newKeys = [...publicKeys];
                          newKeys[index] = e.target.value;
                          setPublicKeys(newKeys);
                        }}
                        className="flex-1"
                      />
                    </div>
                  ))}
                  <Button onClick={addPublicKey} variant="outline" size="sm">
                    + Add Public Key
                  </Button>
                </div>

                <div>
                  <label className="text-sm font-medium text-gray-700 mb-2 block">Service Endpoints</label>
                  {services.map((service, index) => (
                    <div key={index} className="flex gap-2 mb-2">
                      <Input
                        placeholder="Enter service endpoint URL"
                        value={service}
                        onChange={(e) => {
                          const newServices = [...services];
                          newServices[index] = e.target.value;
                          setServices(newServices);
                        }}
                        className="flex-1"
                      />
                    </div>
                  ))}
                  <Button onClick={addService} variant="outline" size="sm">
                    + Add Service
                  </Button>
                </div>

                <Button onClick={handleRegister} className="w-full" disabled={!address}>
                  Register DID
                </Button>
              </div>
            </CardContent>
          </Card>
        ) : (
          <>
            {/* NFT Avatar Section */}
            <Card className="mb-6">
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <Image className="w-5 h-5" />
                  NFT Avatar
                </CardTitle>
                <CardDescription>Set an NFT as your profile picture (ERC721 or ERC1155)</CardDescription>
              </CardHeader>
              <CardContent>
                <div className="space-y-4">
                  {hasAvatar && (
                    <div className="flex items-center gap-4 p-4 bg-gray-50 rounded-lg">
                      <div className="w-16 h-16 rounded-full overflow-hidden bg-gray-200">
                        {/* Current avatar would be displayed here */}
                        <div className="w-full h-full flex items-center justify-center text-gray-400">
                          <Image className="w-8 h-8" />
                        </div>
                      </div>
                      <div className="flex-1">
                        <p className="text-sm font-medium text-gray-900">Current Avatar</p>
                        <p className="text-xs text-gray-500">Contract: {currentAvatarContract?.slice(0, 6)}...{currentAvatarContract?.slice(-4)}</p>
                        <p className="text-xs text-gray-500">Token ID: {currentAvatarTokenId?.toString()}</p>
                      </div>
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={handleRemoveAvatar}
                        className="text-red-600 hover:text-red-700"
                      >
                        <Trash2 className="w-4 h-4 mr-1" />
                        Remove
                      </Button>
                    </div>
                  )}

                  <div className="space-y-3">
                    <div>
                      <label className="text-sm font-medium text-gray-700">NFT Contract Address</label>
                      <Input
                        placeholder="0x..."
                        value={nftContract}
                        onChange={(e) => setNftContract(e.target.value)}
                        className={`mt-1 ${nftContract.trim() && !isAddress(nftContract) ? 'border-red-600' : ''}`}
                      />
                      {nftContract.trim() && !isAddress(nftContract) && (
                        <p className="text-red-600 text-xs">Invalid Ethereum address</p>
                      )}
                    </div>

                    <div className="grid grid-cols-2 gap-4">
                      <div>
                        <label className="text-sm font-medium text-gray-700">Token ID</label>
                        <Input
                          placeholder="123"
                          value={nftTokenId}
                          onChange={(e) => setNftTokenId(e.target.value)}
                          className="mt-1"
                        />
                      </div>
                      <div>
                        <label className="text-sm font-medium text-gray-700">Standard</label>
                        <select
                          value={nftStandard}
                          onChange={(e) => setNftStandard(e.target.value as '721' | '1155')}
                          className="mt-1 w-full h-10 px-3 border border-gray-300 rounded-md text-sm"
                        >
                          <option value="721">ERC721</option>
                          <option value="1155">ERC1155</option>
                        </select>
                      </div>
                    </div>

                    {avatarPreview && (
                      <div className="flex items-center gap-4 p-3 bg-gray-50 rounded-lg">
                        <img
                          src={avatarPreview}
                          alt="Preview"
                          className="w-12 h-12 rounded-full object-cover"
                          onError={() => setAvatarPreview(null)}
                        />
                        <span className="text-sm text-gray-600">Preview</span>
                      </div>
                    )}

                    <div className="flex gap-2">
                      <Button
                        variant="outline"
                        onClick={handlePreviewNFT}
                        disabled={!nftContract || !nftTokenId}
                      >
                        Preview
                      </Button>
                      <Button
                        onClick={handleSetAvatar}
                        disabled={!nftContract || !nftTokenId}
                      >
                        Set as Avatar
                      </Button>
                    </div>
                  </div>

                  <div className="text-xs text-gray-500 bg-amber-100 p-3 rounded-lg">
                    <p className="font-medium text-amber-700">Note:</p>
                    <p>You must own the NFT to set it as your avatar. The NFT contract must be whitelisted by the admin first.</p>
                  </div>
                </div>
              </CardContent>
            </Card>

            {/* Attributes Section */}
            <Card className="mb-6">
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <Key className="w-5 h-5" />
                  Identity Attributes
                </CardTitle>
                <CardDescription>Manage your identity attributes (encrypted)</CardDescription>
              </CardHeader>
              <CardContent>
                <div className="space-y-4">
                  <div className="grid grid-cols-2 gap-4">
                    <Input
                      placeholder="Attribute key (e.g., name, email)"
                      value={attributeKey}
                      onChange={(e) => setAttributeKey(e.target.value)}
                    />
                    <Input
                      placeholder="Attribute value"
                      value={attributeValue}
                      onChange={(e) => setAttributeValue(e.target.value)}
                    />
                  </div>
                  <div className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      id="public"
                      checked={attributePublic}
                      onChange={(e) => setAttributePublic(e.target.checked)}
                      className="w-4 h-4"
                    />
                    <label htmlFor="public" className="text-sm text-gray-700">
                      Make this attribute public
                    </label>
                  </div>
                  <Button onClick={handleSetAttribute} disabled={!attributeKey || !attributeValue}>
                    Set Attribute
                  </Button>

                  {attributeKeys && attributeKeys.length > 0 && (
                    <div className="mt-4">
                      <h4 className="text-sm font-medium text-gray-700 mb-2">Your Attributes</h4>
                      <div className="space-y-2">
                        {attributeKeys.map((key, index) => {
                          const isPublic = publicKeysSet.has(key);
                          return (
                            <div key={index} className="flex items-center justify-between p-3 bg-gray-50 rounded-lg">
                              <span className="text-sm font-medium">{key}</span>
                              <Badge variant="outline" className={`flex items-center gap-1 ${isPublic ? 'text-green-700 border-green-300 bg-green-100' : ''}`}>
                                {isPublic ? (
                                  <><Unlock className="w-3 h-3" />Public</>
                                ) : (
                                  <><Lock className="w-3 h-3" />Private</>
                                )}
                              </Badge>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>
              </CardContent>
            </Card>

            {/* Credentials Section */}
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <Award className="w-5 h-5" />
                  Verifiable Credentials
                </CardTitle>
                <CardDescription>Your issued credentials (KYC, Credit, etc.)</CardDescription>
              </CardHeader>
              <CardContent>
                {userCredentials && userCredentials.length > 0 ? (
                  <div className="space-y-2">
                    {userCredentials.map((credId, index) => (
                      <div key={index} className="flex items-center justify-between p-3 bg-gray-50 rounded-lg">
                        <div className="flex items-center gap-2">
                          <FileText className="w-4 h-4 text-gray-500" />
                          <span className="text-sm font-medium">Credential #{credId.toString()}</span>
                        </div>
                        <Badge className="bg-green-600 flex items-center gap-1">
                          <CheckCircle className="w-3 h-3" />
                          Valid
                        </Badge>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="text-center py-8 text-gray-500">
                    <FileText className="w-12 h-12 mx-auto mb-2 opacity-50" />
                    <p>No credentials yet</p>
                    <p className="text-sm">Contact authorized issuers to get credentials</p>
                  </div>
                )}
              </CardContent>
            </Card>
          </>
        )}
      </main>
    </div>
  );
}
