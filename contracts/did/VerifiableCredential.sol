// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import "@openzeppelin/contracts/access/Ownable.sol";
import "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import "@openzeppelin/contracts/utils/cryptography/ECDSA.sol";

/**
 * @title VerifiableCredential
 * @notice 可验证凭证合约 - 管理凭证的颁发、撤销和验证
 */
contract VerifiableCredential is Ownable, ReentrancyGuard {
    using ECDSA for bytes32;

    // 凭证结构
    struct Credential {
        uint256 id;                   // 凭证ID
        address issuer;               // 发行者地址
        address subject;              // 持有者地址
        string credentialType;        // 凭证类型
        bytes data;                  // 凭证数据（加密）
        uint256 issuedAt;             // 发行时间
        uint256 expiresAt;            // 过期时间
        bool revoked;                 // 是否撤销
        bytes signature;             // 发行者签名
    }

    // 凭证类型配置
    struct CredentialTypeConfig {
        bool enabled;                // 是否启用
        uint256 maxValidityDays;     // 最大有效期（天）
        uint256 requiredIssuerLevel; // 要求的发行者等级
    }

    // 映射：凭证ID -> 凭证
    mapping(uint256 => Credential) public credentials;
    
    // 映射：持有者 -> 凭证ID列表
    mapping(address => uint256[]) public userCredentials;
    
    // 映射：凭证类型 -> 配置
    mapping(string => CredentialTypeConfig) public credentialTypes;
    
    // 授权发行者
    mapping(address => bool) public authorizedIssuers;
    
    // 发行者等级
    mapping(address => uint256) public issuerLevels;

    // 统计
    uint256 public totalCredentials;
    uint256 public activeCredentials;
    uint256 public credentialIdCounter;

    // 事件
    event CredentialIssued(uint256 indexed credentialId, address indexed issuer, address indexed subject, string credentialType);
    event CredentialRevoked(uint256 indexed credentialId, address indexed issuer);
    event CredentialTypeConfigured(string credentialType, bool enabled, uint256 maxValidityDays);
    event IssuerAuthorized(address indexed issuer, uint256 level);
    event IssuerRevoked(address indexed issuer);
    event IssuerLevelUpdated(address indexed issuer, uint256 oldLevel, uint256 newLevel);

    /**
     * @notice 构造函数
     * @param _initialOwner 初始owner地址
     */
    constructor(address _initialOwner) Ownable(_initialOwner) {
    }

    /**
     * @notice 颁发凭证
     * @param _subject 持有者地址
     * @param _credentialType 凭证类型
     * @param _data 凭证数据（加密）
     * @param _validityDays 有效期（天）
     * @param _signature 发行者签名
     */
    function issueCredential(
        address _subject,
        string calldata _credentialType,
        bytes calldata _data,
        uint256 _validityDays,
        bytes calldata _signature
    ) external nonReentrant {
        require(authorizedIssuers[msg.sender], "Not authorized issuer");
        require(_subject != address(0), "Invalid subject");
        require(credentialTypes[_credentialType].enabled, "Credential type not enabled");
        require(_validityDays <= credentialTypes[_credentialType].maxValidityDays, "Validity too long");
        require(issuerLevels[msg.sender] >= credentialTypes[_credentialType].requiredIssuerLevel, "Issuer level too low");

        // 验证签名
        bytes32 hash = keccak256(abi.encodePacked(_subject, _credentialType, _data, block.timestamp));
        bytes32 ethSignedHash = keccak256(abi.encodePacked("\x19Ethereum Signed Message:\n32", hash));
        address signer = ECDSA.recover(ethSignedHash, _signature);
        require(signer == msg.sender, "Invalid signature");

        credentialIdCounter++;
        uint256 credentialId = credentialIdCounter;

        credentials[credentialId] = Credential({
            id: credentialId,
            issuer: msg.sender,
            subject: _subject,
            credentialType: _credentialType,
            data: _data,
            issuedAt: block.timestamp,
            expiresAt: block.timestamp + _validityDays * 1 days,
            revoked: false,
            signature: _signature
        });

        userCredentials[_subject].push(credentialId);
        totalCredentials++;
        activeCredentials++;

        emit CredentialIssued(credentialId, msg.sender, _subject, _credentialType);
    }

    /**
     * @notice 撤销凭证
     * @param _credentialId 凭证ID
     */
    function revokeCredential(uint256 _credentialId) external nonReentrant {
        Credential storage cred = credentials[_credentialId];
        require(cred.id != 0, "Credential not found");
        require(cred.issuer == msg.sender || msg.sender == owner(), "Not authorized");
        require(!cred.revoked, "Already revoked");

        cred.revoked = true;
        activeCredentials--;

        emit CredentialRevoked(_credentialId, msg.sender);
    }

    /**
     * @notice 配置凭证类型（仅owner）
     * @param _credentialType 凭证类型
     * @param _enabled 是否启用
     * @param _maxValidityDays 最大有效期
     */
    function configureCredentialType(
        string calldata _credentialType,
        bool _enabled,
        uint256 _maxValidityDays
    ) external onlyOwner {
        _configureCredentialType(_credentialType, _enabled, _maxValidityDays, 1);
        emit CredentialTypeConfigured(_credentialType, _enabled, _maxValidityDays);
    }

    /**
     * @notice 配置凭证类型带发行者等级要求（仅owner）
     * @param _credentialType 凭证类型
     * @param _enabled 是否启用
     * @param _maxValidityDays 最大有效期
     * @param _requiredIssuerLevel 要求的发行者等级
     */
    function configureCredentialTypeWithLevel(
        string calldata _credentialType,
        bool _enabled,
        uint256 _maxValidityDays,
        uint256 _requiredIssuerLevel
    ) external onlyOwner {
        _configureCredentialType(_credentialType, _enabled, _maxValidityDays, _requiredIssuerLevel);
        emit CredentialTypeConfigured(_credentialType, _enabled, _maxValidityDays);
    }

    /**
     * @notice 授权发行者（仅owner）
     * @param _issuer 发行者地址
     * @param _level 发行者等级
     */
    function authorizeIssuer(address _issuer, uint256 _level) external onlyOwner {
        require(_issuer != address(0), "Invalid address");
        require(_level > 0 && _level <= 10, "Invalid level (1-10)");
        
        authorizedIssuers[_issuer] = true;
        issuerLevels[_issuer] = _level;
        
        emit IssuerAuthorized(_issuer, _level);
    }

    /**
     * @notice 撤销发行者授权（仅owner）
     * @param _issuer 发行者地址
     */
    function revokeIssuer(address _issuer) external onlyOwner {
        authorizedIssuers[_issuer] = false;
        issuerLevels[_issuer] = 0;
        
        emit IssuerRevoked(_issuer);
    }

    /**
     * @notice 更新发行者等级（仅owner）
     * @param _issuer 发行者地址
     * @param _newLevel 新的等级
     */
    function updateIssuerLevel(address _issuer, uint256 _newLevel) external onlyOwner {
        require(authorizedIssuers[_issuer], "Issuer not authorized");
        require(_newLevel > 0 && _newLevel <= 10, "Invalid level (1-10)");
        
        uint256 oldLevel = issuerLevels[_issuer];
        issuerLevels[_issuer] = _newLevel;
        
        emit IssuerLevelUpdated(_issuer, oldLevel, _newLevel);
    }

    /**
     * @notice 验证凭证
     * @param _credentialId 凭证ID
     * @return 是否有效
     */
    function verifyCredential(uint256 _credentialId) external view returns (bool) {
        Credential memory cred = credentials[_credentialId];
        
        if (cred.id == 0) return false;
        if (cred.revoked) return false;
        if (block.timestamp > cred.expiresAt) return false;
        if (!authorizedIssuers[cred.issuer]) return false;
        
        return true;
    }

    /**
     * @notice 获取用户凭证列表
     * @param _subject 持有者地址
     * @return 凭证ID列表
     */
    function getUserCredentials(address _subject) external view returns (uint256[] memory) {
        return userCredentials[_subject];
    }

    /**
     * @notice 获取凭证详情
     * @param _credentialId 凭证ID
     * @return 凭证详情
     */
    function getCredential(uint256 _credentialId) external view returns (Credential memory) {
        return credentials[_credentialId];
    }

    /**
     * @notice 检查用户是否有特定类型的有效凭证
     * @param _subject 持有者地址
     * @param _credentialType 凭证类型
     * @return 是否有有效凭证
     */
    function hasValidCredential(
        address _subject,
        string calldata _credentialType
    ) external view returns (bool) {
        uint256[] memory credIds = userCredentials[_subject];
        
        for (uint256 i = 0; i < credIds.length; i++) {
            Credential memory cred = credentials[credIds[i]];
            
            if (
                !cred.revoked &&
                block.timestamp <= cred.expiresAt &&
                keccak256(bytes(cred.credentialType)) == keccak256(bytes(_credentialType))
            ) {
                return true;
            }
        }
        
        return false;
    }

    /**
     * @notice 获取用户特定类型的凭证数量
     * @param _subject 持有者地址
     * @param _credentialType 凭证类型
     * @return 有效凭证数量
     */
    function getValidCredentialCount(
        address _subject,
        string calldata _credentialType
    ) external view returns (uint256) {
        uint256[] memory credIds = userCredentials[_subject];
        uint256 count = 0;
        
        for (uint256 i = 0; i < credIds.length; i++) {
            Credential memory cred = credentials[credIds[i]];
            
            if (
                !cred.revoked &&
                block.timestamp <= cred.expiresAt &&
                keccak256(bytes(cred.credentialType)) == keccak256(bytes(_credentialType))
            ) {
                count++;
            }
        }
        
        return count;
    }

    /**
     * @notice 内部函数：配置凭证类型
     */
    function _configureCredentialType(
        string calldata _credentialType,
        bool _enabled,
        uint256 _maxValidityDays,
        uint256 _requiredIssuerLevel
    ) internal {
        credentialTypes[_credentialType] = CredentialTypeConfig({
            enabled: _enabled,
            maxValidityDays: _maxValidityDays,
            requiredIssuerLevel: _requiredIssuerLevel
        });
    }
}
