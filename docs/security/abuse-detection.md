# CryptoPilot 恶意请求自动防护

## 目标

系统只在自己的 API 边界内进行防御性欺骗和自动处置，避免向攻击来源发起反向连接或执行任何外部操作。

## 自动判定信号

- 扫描敏感路径，例如 `/.env`、`/wp-config.php`、`/phpmyadmin`、`/server-status`、`/etc/passwd`。
- 自动化扫描 User-Agent，例如 `python-urllib`、`sqlmap`、`zgrab`、`nuclei`、`masscan`。
- 请求中出现路径穿越、脚本注入、SQL 注入或 JNDI / 命令执行标记。
- 登录邮件接口请求作为低权重信号，仍由独立验证码和邮箱/IP限流负责正常登录保护。

## 处置策略

- 扫描路径返回统一 404，避免暴露真实资源状态。
- Redis 记录来源评分，窗口为 15 分钟。
- 评分达到 8 分时封锁该来源 15 分钟，返回 429 和 `Retry-After`。
- 生产环境 Redis 失败时，自动判定模块保持放行，避免误伤全站。登录接口仍然按独立策略在 Redis 不可用时拒绝请求。
- 触发封锁时只记录服务端告警，不向请求方返回评分、规则或内部信息。

## 同步配置与后续扩展

- 将封锁事件接入 Admin 日志中心和告警渠道。
- 将高置信度 IP 推送到 Cloudflare IP Access Rules，默认 15 分钟后自动撤销，并支持 `CLOUDFLARE_AUTO_BLOCK_ALLOWLIST`。服务只在配置 `CLOUDFLARE_AUTO_BLOCK=true`、所选区域或账号 ID 和具备 Account Firewall Access Rules 写权限的 API Token 后启用。账号范围规则会作用于该 Cloudflare 账号下的全部站点，生产环境应优先使用单独账号或明确接受这个范围。
- 结合账号、设备、IP 段和请求序列做多维评分，避免仅依赖单个 User-Agent。
