// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import "@openzeppelin/contracts/access/Ownable.sol";
import "@openzeppelin/contracts/utils/ReentrancyGuard.sol";

/**
 * @title DIDRegistry
 * @notice 去中心化身份注册表 - 管理DID标识符和文档
 */
contract DIDRegistry is Ownable, ReentrancyGuard {
    // DID文档结构
    struct DIDDocument {
        address controller;           // 控制者地址
        string[] publicKeys;          // 公钥列表
        string[] services;            // 服务端点
        uint256 createdAt;            // 创建时间
        uint256 updatedAt;            // 更新时间
        bool active;                  // 是否激活
        uint256 level;                // 身份等级（影响权限）
        uint256 reputation;           // 信誉分数
    }

    // 映射：钱包地址 -> DID文档
    mapping(address => DIDDocument) public didDocuments;
    
    // 映射：DID标识符 -> 钱包地址
    mapping(string => address) public didToAddress;
    
    // 授权发行者列表
    mapping(address => bool) public authorizedIssuers;

    // 行为积分账本（由 ProtocolEngine 自动记账）
    mapping(address => uint256) public behaviorScore;

    // 协议引擎地址（唯一能记账的合约）
    address public protocolEngine;

    // 统计
    uint256 public totalDIDs;
    uint256 public activeDIDs;

    // 事件
    event DIDRegistered(address indexed wallet, string did);
    event DIDUpdated(address indexed wallet, string did);
    event DIDTransferred(address indexed oldController, address indexed newController, string did);
    event DIDFrozen(address indexed wallet, string did);
    event DIDUnfrozen(address indexed wallet, string did);
    event DIDLevelUpdated(address indexed wallet, uint256 oldLevel, uint256 newLevel);
    event ReputationUpdated(address indexed wallet, uint256 oldReputation, uint256 newReputation);
    event IssuerAuthorized(address indexed issuer);
    event IssuerRevoked(address indexed issuer);
    event BehaviorRecorded(address indexed user, int256 delta, uint256 newScore);
    event ProtocolEngineUpdated(address indexed oldEngine, address indexed newEngine);

    /**
     * @notice 构造函数
     * @param _initialOwner 初始owner地址
     */
    constructor(address _initialOwner) Ownable(_initialOwner) {}

    /**
     * @notice 仅协议引擎可调用
     */
    modifier onlyProtocolEngine() {
        require(msg.sender == protocolEngine, "Not protocol engine");
        _;
    }

    /**
     * @notice 设置协议引擎地址（仅 owner）
     * @param _engine 协议引擎合约地址
     */
    function setProtocolEngine(address _engine) external onlyOwner {
        require(_engine != address(0), "Invalid engine address");
        address oldEngine = protocolEngine;
        protocolEngine = _engine;
        emit ProtocolEngineUpdated(oldEngine, _engine);
    }

    /**
     * @notice 注册DID（钱包地址自动注册）
     * @param _publicKeys 公钥列表
     * @param _services 服务端点列表
     */
    function registerDID(
        string[] calldata _publicKeys,
        string[] calldata _services
    ) external nonReentrant {
        require(didDocuments[msg.sender].controller == address(0), "DID already registered");
        require(_publicKeys.length > 0, "At least one public key required");

        string memory did = generateDID(msg.sender);
        
        didDocuments[msg.sender] = DIDDocument({
            controller: msg.sender,
            publicKeys: _publicKeys,
            services: _services,
            createdAt: block.timestamp,
            updatedAt: block.timestamp,
            active: true,
            level: 1, // 默认等级1
            reputation: 0
        });

        didToAddress[did] = msg.sender;
        totalDIDs++;
        activeDIDs++;

        emit DIDRegistered(msg.sender, did);
    }

    /**
     * @notice 更新DID文档
     * @param _publicKeys 新的公钥列表
     * @param _services 新的服务端点列表
     */
    function updateDID(
        string[] calldata _publicKeys,
        string[] calldata _services
    ) external nonReentrant {
        require(didDocuments[msg.sender].controller == msg.sender, "Not controller");
        require(didDocuments[msg.sender].active, "DID not active");

        didDocuments[msg.sender].publicKeys = _publicKeys;
        didDocuments[msg.sender].services = _services;
        didDocuments[msg.sender].updatedAt = block.timestamp;

        string memory did = generateDID(msg.sender);
        emit DIDUpdated(msg.sender, did);
    }

    /**
     * @notice 转移DID所有权
     * @param _newController 新的控制者地址
     */
    function transferDID(address _newController) external nonReentrant {
        require(didDocuments[msg.sender].controller == msg.sender, "Not controller");
        require(_newController != address(0), "Invalid address");
        require(didDocuments[_newController].controller == address(0), "New controller already has DID");

        string memory did = generateDID(msg.sender);
        address oldController = msg.sender;

        // 转移DID文档
        didDocuments[_newController] = didDocuments[msg.sender];
        didDocuments[_newController].controller = _newController;
        didDocuments[_newController].updatedAt = block.timestamp;

        // 更新映射
        didToAddress[did] = _newController;

        // 清除旧DID
        delete didDocuments[msg.sender];

        emit DIDTransferred(oldController, _newController, did);
    }

    /**
     * @notice 冻结DID（仅owner或授权发行者）
     * @param _wallet 要冻结的钱包地址
     */
    function freezeDID(address _wallet) external nonReentrant {
        require(
            msg.sender == owner() || authorizedIssuers[msg.sender],
            "Not authorized"
        );
        require(didDocuments[_wallet].controller != address(0), "DID not registered");
        require(didDocuments[_wallet].active, "DID already frozen");

        didDocuments[_wallet].active = false;
        activeDIDs--;

        string memory did = generateDID(_wallet);
        emit DIDFrozen(_wallet, did);
    }

    /**
     * @notice 解冻DID（仅owner）
     * @param _wallet 要解冻的钱包地址
     */
    function unfreezeDID(address _wallet) external onlyOwner nonReentrant {
        require(didDocuments[_wallet].controller != address(0), "DID not registered");
        require(!didDocuments[_wallet].active, "DID not frozen");

        didDocuments[_wallet].active = true;
        activeDIDs++;

        string memory did = generateDID(_wallet);
        emit DIDUnfrozen(_wallet, did);
    }

    /**
     * @notice 更新DID等级（仅授权发行者）
     * @param _wallet 钱包地址
     * @param _newLevel 新的等级
     */
    function updateDIDLevel(address _wallet, uint256 _newLevel) external nonReentrant {
        require(authorizedIssuers[msg.sender], "Not authorized issuer");
        require(didDocuments[_wallet].controller != address(0), "DID not registered");
        require(_newLevel > 0 && _newLevel <= 10, "Invalid level (1-10)");

        uint256 oldLevel = didDocuments[_wallet].level;
        didDocuments[_wallet].level = _newLevel;
        didDocuments[_wallet].updatedAt = block.timestamp;

        emit DIDLevelUpdated(_wallet, oldLevel, _newLevel);
    }

    /**
     * @notice 更新信誉分数（仅授权发行者）
     * @param _wallet 钱包地址
     * @param _newReputation 新的信誉分数
     */
    function updateReputation(address _wallet, uint256 _newReputation) external nonReentrant {
        require(authorizedIssuers[msg.sender], "Not authorized issuer");
        require(didDocuments[_wallet].controller != address(0), "DID not registered");

        uint256 oldReputation = didDocuments[_wallet].reputation;
        didDocuments[_wallet].reputation = _newReputation;
        didDocuments[_wallet].updatedAt = block.timestamp;

        emit ReputationUpdated(_wallet, oldReputation, _newReputation);
    }

    /**
     * @notice 记录用户行为，自动累计积分并结算 DID 等级
     * @dev 仅 ProtocolEngine 可调用；未注册 DID 的用户跳过
     * @param user 用户地址
     * @param delta 积分变化量（正数加分，负数扣分，扣到 0 为止）
     */
    function recordBehavior(address user, int256 delta) external onlyProtocolEngine {
        if (didDocuments[user].controller == address(0)) {
            return;
        }

        if (delta > 0) {
            behaviorScore[user] += uint256(delta);
        } else {
            uint256 d = uint256(-delta);
            behaviorScore[user] = behaviorScore[user] > d ? behaviorScore[user] - d : 0;
        }

        uint256 newLevel = scoreToLevel(behaviorScore[user]);
        uint256 oldLevel = didDocuments[user].level;
        if (newLevel != oldLevel) {
            didDocuments[user].level = newLevel;
            didDocuments[user].updatedAt = block.timestamp;
            emit DIDLevelUpdated(user, oldLevel, newLevel);
        }

        emit BehaviorRecorded(user, delta, behaviorScore[user]);
    }

    /**
     * @notice 根据行为积分计算 DID 等级（1-10）
     * @param score 行为积分
     * @return 等级
     */
    function scoreToLevel(uint256 score) public pure returns (uint256) {
        if (score >= 225) return 10;
        if (score >= 180) return 9;
        if (score >= 140) return 8;
        if (score >= 105) return 7;
        if (score >= 75)  return 6;
        if (score >= 50)  return 5;
        if (score >= 30)  return 4;
        if (score >= 15)  return 3;
        if (score >= 5)   return 2;
        return 1;
    }

    /**
     * @notice 授权发行者（仅owner）
     * @param _issuer 发行者地址
     */
    function authorizeIssuer(address _issuer) external onlyOwner {
        require(_issuer != address(0), "Invalid address");
        authorizedIssuers[_issuer] = true;
        emit IssuerAuthorized(_issuer);
    }

    /**
     * @notice 撤销发行者授权（仅owner）
     * @param _issuer 发行者地址
     */
    function revokeIssuer(address _issuer) external onlyOwner {
        authorizedIssuers[_issuer] = false;
        emit IssuerRevoked(_issuer);
    }

    /**
     * @notice 生成DID标识符
     * @param _wallet 钱包地址
     * @return DID标识符
     */
    function generateDID(address _wallet) public pure returns (string memory) {
        return string(abi.encodePacked("did:stb:", toHexString(_wallet)));
    }

    /**
     * @notice 获取DID文档
     * @param _wallet 钱包地址
     * @return DID文档
     */
    function getDIDDocument(address _wallet) external view returns (DIDDocument memory) {
        return didDocuments[_wallet];
    }

    /**
     * @notice 检查DID是否存在
     * @param _wallet 钱包地址
     * @return 是否存在
     */
    function isDIDRegistered(address _wallet) external view returns (bool) {
        return didDocuments[_wallet].controller != address(0);
    }

    /**
     * @notice 获取DID等级
     * @param _wallet 钱包地址
     * @return 等级
     */
    function getDIDLevel(address _wallet) external view returns (uint256) {
        return didDocuments[_wallet].level;
    }

    /**
     * @notice 获取信誉分数
     * @param _wallet 钱包地址
     * @return 信誉分数
     */
    function getReputation(address _wallet) external view returns (uint256) {
        return didDocuments[_wallet].reputation;
    }

    /**
     * @notice 辅助函数：数字转hex字符
     */
    function toHexDigit(uint8 _value) internal pure returns (bytes1) {
        if (_value < 10) {
            return bytes1(_value + 48);
        } else {
            return bytes1(_value + 87);
        }
    }

    /**
     * @notice 辅助函数：地址转hex字符串
     */
    function toHexString(address _addr) internal pure returns (string memory) {
        bytes memory buffer = new bytes(42);
        buffer[0] = '0';
        buffer[1] = 'x';
        uint160 addr = uint160(_addr);
        for (uint256 i = 0; i < 20; i++) {
            uint8 byteVal = uint8(addr >> (8 * (19 - i)));
            buffer[2 + i * 2] = toHexDigit(byteVal >> 4);
            buffer[3 + i * 2] = toHexDigit(byteVal & 0x0f);
        }
        return string(buffer);
    }
}
