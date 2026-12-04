## 项目经历：去中心化超额抵押稳定币系统（STB Stablecoin）

**项目描述：** 基于 Solidity 和 React 19 构建的超额抵押稳定币系统，部署于 Sepolia 测试网络。系统采用超额抵押 + 治理代币配额 + DID 信用分级机制，通过 USDC/ETH 质押品加 GOV 治理代币共同支撑 STB 稳定币锚定 1 美元。核心合约包含抵押引擎（ProtocolEngine）、清算模块、DID 去中心化身份注册表、链上治理（Governor + Timelock）、流动性挖矿以及直接调用 Uniswap V3 池子的 SwapRouter。DID 身份等级可降低抵押率要求、提升投票权重和流动性挖矿收益。前端使用 React 19 + TypeScript + wagmi/viem + shadcn/ui 技术栈，实现了 11 个功能页面，涵盖铸币赎回、治理投票、清算扫描、流动性管理、DID 身份管理等完整业务闭环。采用 React.lazy 代码分割、双层错误边界隔离、键盘无障碍操作（Escape/焦点可见）、输入校验（EIP-55 地址 + 小数位限制）等工程实践，撰写 7 套 Vitest + React Testing Library 测试文件，合约端使用 Hardhat + OpenZeppelin v5 完成 6 套核心流程测试。
