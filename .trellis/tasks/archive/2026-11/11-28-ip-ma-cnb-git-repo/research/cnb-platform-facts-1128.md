# cnb 平台与账号事实(2026-11-28 实测)

> 时点证据,核账日 2026-11-28。令牌值一律未记录、未写入本文件。

## 一、官方文档(域名是 docs.cnb.cool,不是 docs.cnb.cc)

索引 `https://docs.cnb.cool/zh/llms.txt`,全文 `https://docs.cnb.cool/zh/llms-full.txt`,每个页面都有 `.md` 版本。

| 主题 | 事实 | 出处 |
|---|---|---|
| Git 地址与认证 | 仓库地址 = 仓库页面地址 `https://cnb.cool/<组织>/<仓库>`;**只支持 HTTPS + 访问令牌,不支持 SSH**;用户名固定填 `cnb`,密码填访问令牌 | https://docs.cnb.cool/zh/guide/git-access.md |
| 访问令牌 | 在 `个人设置 → 访问令牌`(https://cnb.cool/profile/token)创建;令牌按「使用范围/授权范围」限权;公开资源默认只读,私有资源默认无权限 | https://docs.cnb.cool/zh/guide/access-token.md |
| 角色权限 | 在组织下「创建仓库/制品库」:负责人 ✔、管理员 ✔;向私有仓库「推送」:负责人/管理员/开发者 | https://docs.cnb.cool/zh/guide/role-permissions.md |
| 计费 | 每个顶级组织独立结算。**仓库存储(Git 对象)免费 100 GiB**;**对象存储(制品、LFS 对象、图片附件)免费 100 GiB**;超出各 ¥1/GiB/月。用量入口:`组织 → 设置 → 用量管理`、`仓库 → 设置 → 用量统计` | https://docs.cnb.cool/zh/pricing.md |
| 单文件/单次推送上限 | **官方全文检索无此规定**(检索词:LFS、单文件、大文件、100MB、仓库容量、单次推送;唯一命中的 100MB 是「云原生开发工作区备份」的规则,与 git 推送无关) | llms-full.txt 检索 |
| 安全扫描 | 「扫描默认开箱即用,无需配置」;现有能力 `secrets`(密钥检测)与 `software-composition-analysis`;可用根目录 `.scanignore` 缩小范围 | https://docs.cnb.cool/zh/security/intro.md |
| 流水线 | 只在仓库有 `.cnb.yml` 时触发;本仓库不放 `.cnb.yml` | https://docs.cnb.cool/zh/faq.md |
| OpenAPI | 服务地址 `https://api.cnb.cool`,Swagger `https://api.cnb.cool/swagger.json`(2026-11-28 取到 203 条路径);请求头 `Authorization: Bearer <令牌>` | https://docs.cnb.cool/zh/develops/openapi.md |
| CNB CLI | 官方命令行工具存在;本机未安装(`which cnb` 无结果)→ 用 curl 直调接口 | https://docs.cnb.cool/zh/develops/cnb-cli.md |

### 本任务会用到的接口(取自 Swagger)

| 接口 | 用途 | 令牌所需权限 | 备注 |
|---|---|---|---|
| `POST /{slug}/-/repos` | 在指定组织下建仓库 | `group-resource:rw` | 请求体 `{name, description?, visibility}`,**visibility 缺省值是 `public`**,可选 `public` / `private` / `secret` |
| `GET /user/repos?search=<词>` | 列出我有权限的仓库 | `account-engage:r` | 返回含 `path`、`visibility_level`、`access` |
| `GET /user/groups` | 顶层组织列表 | `account-engage:r` | 返回含 `path`、`access_role` |
| `GET /{repo}` | 仓库详情 | `repo-basic-info:r` | MYSSIA 的令牌没有这个权限(见下) |
| `DELETE /{repo}` | 删除仓库 | — | **本任务永不调用** |

## 二、账号与名下关系(只读接口实测)

本机有两套 cnb 令牌,分属两个不同账号:

| 令牌 | 存放位置 | 所属账号(接口 `GET /user` 返回) | 用途 |
|---|---|---|---|
| 令牌 A | MYSSIA 仓库本地配置 `.git/config`:`credential.https://cnb.cool/zhuhaichenjin.password` 与 `credential.https://cnb.cool.password`(同值),用户名 `cnb` | `cnb.dsV84BvEAGA` | **MYSSIA 推送用的就是它** = 用户所说的「这个账号」 |
| 令牌 B | 全局 `~/.gitconfig`:`credential.https://cnb.cool.password` | `zhuzibaijiasheidetianxia` | 另一个账号,**不是** zhuhaichenjin 的成员 |

推论:新仓库如果不在自己的本地配置里写明令牌 A,git 会退回用全局的令牌 B 推送,会被拒绝。所以**新仓库必须带仓库本地凭据**。

令牌 A 看到的名下关系:

- `GET /user/groups` → 只有一个顶层组织:**`zhuhaichenjin`**(描述「私有项目」,建于 2026-10-28,成员 1 人,仓库 1 个),令牌 A 所在账号在其中的角色是 **`Owner`(负责人)** → 有资格在该组织下建仓库。
- `GET /user/repos?search=zhuhaichenjin` → `zhuhaichenjin/MYSSIA`:`visibility_level: "Private"`、`access: "Owner"`。即 **MYSSIA 是私有仓库**。
- `GET /zhuhaichenjin/MYSSIA` → 报错 `errcode 10023`(令牌缺 `repo-basic-info:r`)→ 令牌 A 的授权范围很窄;**它有没有 `group-resource:rw`(建仓权限)没有测过**,只能到建仓那一步才知道,或由用户在 https://cnb.cool/profile/token 页面查看。
- 未登录访问 `https://cnb.cool/zhuhaichenjin/MYSSIA` 返回 404(与私有一致);组织主页返回 200。

## 三、MYSSIA 仓库现状(参照做法)

- 远端 `https://cnb.cool/zhuhaichenjin/MYSSIA`,分支 `main`,`main...origin/main` 同步。
- 本地身份 `user.name=cnb.dsV84BvEAGA`,`user.email` 为 cnb 的 noreply 地址(形如 `<串>+cnb.dsV84BvEAGA@noreply.cnb.cool`)。
- `.git` 共 199 MB,1,226 次提交,跟踪 1,414 个文件,**没有使用 LFS**(`.gitattributes` 只有一条 `merge=union` 规则)。
- `.gitignore` 首行写着「安全红线:私有数据零上传」。
- 本地还有 `.cnb.yml`(流水线)与 `.cnb/envs.yml` —— 这是代码仓库的做法,数据仓库不需要。

## 四、对本任务的直接约束

1. 推送只能走 HTTPS + 令牌 A,凭据写在新仓库自己的 `.git/config`,不动全局配置。
2. 建仓必须显式指定 `private`(接口缺省是公开)。
3. 16 GB 远低于两项 100 GiB 免费额度,不产生费用;以后要盯的是「历史只增不减」。
4. 平台默认会扫密钥——这是第二道网,但不能代替本地推送前的自查。
5. 大文件没有平台层面的硬上限可依,是否走 LFS 按工程稳健性决定(见 design)。
