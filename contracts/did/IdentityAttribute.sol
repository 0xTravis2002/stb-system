// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import "@openzeppelin/contracts/access/Ownable.sol";
import "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import "@openzeppelin/contracts/token/ERC721/IERC721.sol";
import "@openzeppelin/contracts/token/ERC1155/IERC1155.sol";

/**
 * @title IdentityAttribute
 * @notice 身份属性合约 - 存储和管理用户身份属性（加密存储）
 */
contract IdentityAttribute is Ownable, ReentrancyGuard {
    // 属性结构
    struct Attribute {
        string key;                  // 属性键
        bytes value;                // 属性值（加密）
        uint256 updatedAt;           // 更新时间
        bool public_;                // 是否公开
        bool verified;              // 是否已验证
        address verifier;           // 验证者地址
    }

    // 属性访问权限
    struct AccessPermission {
        address grantee;             // 被授权者
        string[] allowedKeys;        // 允许访问的属性键
        uint256 grantedAt;           // 授权时间
        bool active;                 // 是否激活
    }

    // 映射：用户地址 -> 属性列表
    mapping(address => Attribute[]) public userAttributes;
    
    // 映射：用户地址 -> 属性键 -> 属性索引
    mapping(address => mapping(string => uint256)) public attributeIndex;
    
    // 映射：用户地址 -> 授权列表
    mapping(address => AccessPermission[]) public accessPermissions;
    
    // 授权验证者
    mapping(address => bool) public authorizedVerifiers;

    // 统计
    uint256 public totalAttributes;

    // NFT头像结构
    struct NFTAvatar {
        address contractAddress;    // NFT合约地址
        uint256 tokenId;             // Token ID
        uint8 tokenStandard;         // 1=ERC721, 2=ERC1155
        bool isSet;                  // 是否已设置
    }

    // 用户头像映射
    mapping(address => NFTAvatar) public userAvatars;

    // 支持的NFT合约白名单
    mapping(address => bool) public allowedNFTContracts;

    // 事件
    event AttributeSet(address indexed user, string key, bool public_);
    event AttributeUpdated(address indexed user, string key);
    event AttributeVerified(address indexed user, string key, address indexed verifier);
    event AccessGranted(address indexed user, address indexed grantee, string[] allowedKeys);
    event AccessRevoked(address indexed user, address indexed grantee);
    event VerifierAuthorized(address indexed verifier);
    event VerifierRevoked(address indexed verifier);
    event AvatarSet(address indexed user, address indexed contractAddress, uint256 tokenId, uint8 tokenStandard);
    event AvatarRemoved(address indexed user);
    event NFTContractAllowed(address indexed contractAddress);
    event NFTContractDisallowed(address indexed contractAddress);

    /**
     * @notice 构造函数
     * @param _initialOwner 初始owner地址
     */
    constructor(address _initialOwner) Ownable(_initialOwner) {}

    /**
     * @notice 设置属性
     * @param _key 属性键
     * @param _value 属性值（加密）
     * @param _public_ 是否公开
     */
    function setAttribute(
        string calldata _key,
        bytes calldata _value,
        bool _public_
    ) external nonReentrant {
        _setAttributeInternal(_key, _value, _public_);
    }

    /**
     * @notice 内部函数：设置属性
     */
    function _setAttributeInternal(
        string calldata _key,
        bytes calldata _value,
        bool _public_
    ) internal {
        require(bytes(_key).length > 0, "Key cannot be empty");
        require(_value.length > 0, "Value cannot be empty");

        // 检查属性是否已存在
        if (attributeIndex[msg.sender][_key] == 0) {
            // 新属性
            userAttributes[msg.sender].push(Attribute({
                key: _key,
                value: _value,
                updatedAt: block.timestamp,
                public_: _public_,
                verified: false,
                verifier: address(0)
            }));
            attributeIndex[msg.sender][_key] = userAttributes[msg.sender].length;
            totalAttributes++;
            emit AttributeSet(msg.sender, _key, _public_);
        } else {
            // 更新现有属性
            uint256 index = attributeIndex[msg.sender][_key] - 1;
            userAttributes[msg.sender][index].value = _value;
            userAttributes[msg.sender][index].updatedAt = block.timestamp;
            userAttributes[msg.sender][index].public_ = _public_;
            emit AttributeUpdated(msg.sender, _key);
        }
    }

    /**
     * @notice 批量设置属性
     * @param _keys 属性键数组
     * @param _values 属性值数组（加密）
     * @param _public_ 是否公开数组
     */
    function batchSetAttributes(
        string[] calldata _keys,
        bytes[] calldata _values,
        bool[] calldata _public_
    ) external nonReentrant {
        require(_keys.length == _values.length && _keys.length == _public_.length, "Arrays length mismatch");
        
        for (uint256 i = 0; i < _keys.length; i++) {
            _setAttributeInternal(_keys[i], _values[i], _public_[i]);
        }
    }

    /**
     * @notice 验证属性（仅授权验证者）
     * @param _user 用户地址
     * @param _key 属性键
     */
    function verifyAttribute(address _user, string calldata _key) external nonReentrant {
        require(authorizedVerifiers[msg.sender], "Not authorized verifier");
        require(attributeIndex[_user][_key] != 0, "Attribute not found");

        uint256 index = attributeIndex[_user][_key] - 1;
        userAttributes[_user][index].verified = true;
        userAttributes[_user][index].verifier = msg.sender;
        userAttributes[_user][index].updatedAt = block.timestamp;

        emit AttributeVerified(_user, _key, msg.sender);
    }

    /**
     * @notice 授权访问属性
     * @param _grantee 被授权者地址
     * @param _allowedKeys 允许访问的属性键
     */
    function grantAccess(address _grantee, string[] calldata _allowedKeys) external nonReentrant {
        require(_grantee != address(0), "Invalid address");
        require(_allowedKeys.length > 0, "No keys specified");

        accessPermissions[msg.sender].push(AccessPermission({
            grantee: _grantee,
            allowedKeys: _allowedKeys,
            grantedAt: block.timestamp,
            active: true
        }));

        emit AccessGranted(msg.sender, _grantee, _allowedKeys);
    }

    /**
     * @notice 撤销访问权限
     * @param _grantee 被授权者地址
     */
    function revokeAccess(address _grantee) external nonReentrant {
        AccessPermission[] storage permissions = accessPermissions[msg.sender];
        
        for (uint256 i = 0; i < permissions.length; i++) {
            if (permissions[i].grantee == _grantee) {
                permissions[i].active = false;
                emit AccessRevoked(msg.sender, _grantee);
                return;
            }
        }
        
        revert("Permission not found");
    }

    /**
     * @notice 授权验证者（仅owner）
     * @param _verifier 验证者地址
     */
    function authorizeVerifier(address _verifier) external onlyOwner {
        require(_verifier != address(0), "Invalid address");
        authorizedVerifiers[_verifier] = true;
        emit VerifierAuthorized(_verifier);
    }

    /**
     * @notice 撤销验证者授权（仅owner）
     * @param _verifier 验证者地址
     */
    function revokeVerifier(address _verifier) external onlyOwner {
        authorizedVerifiers[_verifier] = false;
        emit VerifierRevoked(_verifier);
    }

    /**
     * @notice 获取公开属性
     * @param _user 用户地址
     * @param _key 属性键
     * @return 属性值
     */
    function getPublicAttribute(address _user, string calldata _key) external view returns (bytes memory) {
        uint256 index = attributeIndex[_user][_key];
        require(index != 0, "Attribute not found");
        
        Attribute memory attr = userAttributes[_user][index - 1];
        require(attr.public_, "Attribute not public");
        
        return attr.value;
    }

    /**
     * @notice 获取属性（用户自己或已授权者）
     * @param _user 用户地址
     * @param _key 属性键
     * @return 属性值
     */
    function getAttribute(address _user, string calldata _key) external view returns (bytes memory) {
        // 用户自己可以访问
        if (msg.sender == _user) {
            uint256 index = attributeIndex[_user][_key];
            require(index != 0, "Attribute not found");
            return userAttributes[_user][index - 1].value;
        }

        // 检查是否有访问权限
        AccessPermission[] memory permissions = accessPermissions[_user];
        for (uint256 i = 0; i < permissions.length; i++) {
            if (permissions[i].grantee == msg.sender && permissions[i].active) {
                for (uint256 j = 0; j < permissions[i].allowedKeys.length; j++) {
                    if (keccak256(bytes(permissions[i].allowedKeys[j])) == keccak256(bytes(_key))) {
                        uint256 index = attributeIndex[_user][_key];
                        require(index != 0, "Attribute not found");
                        return userAttributes[_user][index - 1].value;
                    }
                }
            }
        }

        revert("Access denied");
    }

    /**
     * @notice 获取用户所有属性键
     * @param _user 用户地址
     * @return 属性键列表
     */
    function getUserAttributeKeys(address _user) external view returns (string[] memory) {
        Attribute[] memory attrs = userAttributes[_user];
        string[] memory keys = new string[](attrs.length);
        
        for (uint256 i = 0; i < attrs.length; i++) {
            keys[i] = attrs[i].key;
        }
        
        return keys;
    }

    /**
     * @notice 获取用户公开属性键
     * @param _user 用户地址
     * @return 公开属性键列表
     */
    function getPublicAttributeKeys(address _user) external view returns (string[] memory) {
        Attribute[] memory attrs = userAttributes[_user];
        uint256 publicCount = 0;
        
        // 先计算公开属性数量
        for (uint256 i = 0; i < attrs.length; i++) {
            if (attrs[i].public_) {
                publicCount++;
            }
        }
        
        // 填充公开属性键
        string[] memory keys = new string[](publicCount);
        uint256 index = 0;
        
        for (uint256 i = 0; i < attrs.length; i++) {
            if (attrs[i].public_) {
                keys[index] = attrs[i].key;
                index++;
            }
        }
        
        return keys;
    }

    /**
     * @notice 获取属性元数据（不返回值）
     * @param _user 用户地址
     * @param _key 属性键
     * @return exists 是否存在
     * @return public_ 是否公开
     * @return verified 是否已验证
     * @return updatedAt 更新时间
     */
    function getAttributeMetadata(address _user, string calldata _key) external view returns (
        bool exists,
        bool public_,
        bool verified,
        uint256 updatedAt
    ) {
        uint256 index = attributeIndex[_user][_key];
        if (index == 0) {
            return (false, false, false, 0);
        }
        
        Attribute memory attr = userAttributes[_user][index - 1];
        return (true, attr.public_, attr.verified, attr.updatedAt);
    }

    /**
     * @notice 检查是否有访问权限
     * @param _user 用户地址
     * @param _key 属性键
     * @return 是否有权限
     */
    function hasAccessPermission(address _user, string calldata _key) external view returns (bool) {
        // 用户自己有权限
        if (msg.sender == _user) return true;

        // 检查授权
        AccessPermission[] memory permissions = accessPermissions[_user];
        for (uint256 i = 0; i < permissions.length; i++) {
            if (permissions[i].grantee == msg.sender && permissions[i].active) {
                for (uint256 j = 0; j < permissions[i].allowedKeys.length; j++) {
                    if (keccak256(bytes(permissions[i].allowedKeys[j])) == keccak256(bytes(_key))) {
                        return true;
                    }
                }
            }
        }

        return false;
    }

    /**
     * @notice 获取用户属性数量
     * @param _user 用户地址
     * @return 属性数量
     */
    function getAttributeCount(address _user) external view returns (uint256) {
        return userAttributes[_user].length;
    }

    // ==================== NFT Avatar Functions ====================

    /**
     * @notice 设置NFT头像
     * @param _contractAddress NFT合约地址
     * @param _tokenId Token ID
     * @param _tokenStandard Token标准 (1=ERC721, 2=ERC1155)
     */
    function setAvatar(
        address _contractAddress,
        uint256 _tokenId,
        uint8 _tokenStandard
    ) external nonReentrant {
        require(_contractAddress != address(0), "Invalid contract address");
        require(_tokenStandard == 1 || _tokenStandard == 2, "Invalid token standard");
        require(allowedNFTContracts[_contractAddress], "NFT contract not allowed");

        // 验证用户是否拥有该NFT
        if (_tokenStandard == 1) {
            // ERC721
            IERC721 nft = IERC721(_contractAddress);
            require(nft.ownerOf(_tokenId) == msg.sender, "Not token owner");
        } else {
            // ERC1155
            IERC1155 nft = IERC1155(_contractAddress);
            require(nft.balanceOf(msg.sender, _tokenId) > 0, "No token balance");
        }

        userAvatars[msg.sender] = NFTAvatar({
            contractAddress: _contractAddress,
            tokenId: _tokenId,
            tokenStandard: _tokenStandard,
            isSet: true
        });

        emit AvatarSet(msg.sender, _contractAddress, _tokenId, _tokenStandard);
    }

    /**
     * @notice 移除头像
     */
    function removeAvatar() external nonReentrant {
        require(userAvatars[msg.sender].isSet, "No avatar set");
        delete userAvatars[msg.sender];
        emit AvatarRemoved(msg.sender);
    }

    /**
     * @notice 获取用户头像
     * @param _user 用户地址
     * @return 头像信息
     */
    function getAvatar(address _user) external view returns (NFTAvatar memory) {
        return userAvatars[_user];
    }

    /**
     * @notice 检查用户是否设置了头像
     * @param _user 用户地址
     * @return 是否设置了头像
     */
    function hasAvatar(address _user) external view returns (bool) {
        return userAvatars[_user].isSet;
    }

    /**
     * @notice 添加允许的NFT合约（仅owner）
     * @param _contractAddress NFT合约地址
     */
    function allowNFTContract(address _contractAddress) external onlyOwner {
        require(_contractAddress != address(0), "Invalid address");
        allowedNFTContracts[_contractAddress] = true;
        emit NFTContractAllowed(_contractAddress);
    }

    /**
     * @notice 移除允许的NFT合约（仅owner）
     * @param _contractAddress NFT合约地址
     */
    function disallowNFTContract(address _contractAddress) external onlyOwner {
        allowedNFTContracts[_contractAddress] = false;
        emit NFTContractDisallowed(_contractAddress);
    }

    /**
     * @notice 验证头像有效性
     * @param _user 用户地址
     * @return 是否有效（用户仍拥有该NFT）
     */
    function isAvatarValid(address _user) external view returns (bool) {
        NFTAvatar memory avatar = userAvatars[_user];
        if (!avatar.isSet) return false;

        // 检查合约是否仍被允许
        if (!allowedNFTContracts[avatar.contractAddress]) return false;

        // 检查用户是否仍拥有该NFT
        if (avatar.tokenStandard == 1) {
            // ERC721
            try IERC721(avatar.contractAddress).ownerOf(avatar.tokenId) returns (address owner) {
                return owner == _user;
            } catch {
                return false;
            }
        } else {
            // ERC1155
            try IERC1155(avatar.contractAddress).balanceOf(_user, avatar.tokenId) returns (uint256 balance) {
                return balance > 0;
            } catch {
                return false;
            }
        }
    }
}
