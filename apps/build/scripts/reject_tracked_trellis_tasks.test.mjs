// @vitest-environment node
// reject_tracked_trellis_tasks.sh 的夹具自测(2026-12-03 用户裁定:.trellis 下面的任务不应该上传)。
// 九条用例全部经命令行这一公共接口(spawnSync 起脚本)断言退出码与输出,不触达脚本内部
// (放行、增改改名拦、删除放行、无 HEAD、子目录调用、裸仓库、索引损坏、非仓库)。
// 夹具仓库与临时索引都住在临时目录里(GIT_INDEX_FILE 指向另建的索引),真实仓库的索引与对象库不被触碰。
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'

const SCRIPT = fileURLToPath(new URL('./reject_tracked_trellis_tasks.sh', import.meta.url))
const TASK = '.trellis/tasks/demo/prd.md'
const tmpRoots = []

afterEach(() => {
  while (tmpRoots.length) fs.rmSync(tmpRoots.pop(), { recursive: true, force: true })
})

function git(cwd, env, ...args) {
  return spawnSync('git', args, { cwd, env: { ...process.env, ...env }, encoding: 'utf8' })
}

function write(repo, relPath, content) {
  const target = path.join(repo, relPath)
  fs.mkdirSync(path.dirname(target), { recursive: true })
  fs.writeFileSync(target, content)
}

function makeRepo(base) {
  const repo = path.join(base, 'repo')
  fs.mkdirSync(repo)
  expect(git(repo, {}, 'init', '-q', '-b', 'main').status).toBe(0)
  return repo
}

function commitAll(repo, message) {
  expect(git(repo, {}, 'add', '--', '.').status).toBe(0)
  const done = git(repo, {}, '-c', 'user.name=t', '-c', 'user.email=t@t.local', '-c', 'commit.gpgsign=false',
    'commit', '-q', '--no-verify', '-m', message)
  expect(done.status).toBe(0)
}

// 临时夹具仓库:一件已提交的普通件;trackedTask=true 时再提交一件任务档(模拟历史遗留的已跟踪任务档)。
function fixture({ trackedTask = false } = {}) {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'mystudio-reject-trellis-tasks-'))
  tmpRoots.push(base)
  const repo = makeRepo(base)
  write(repo, 'a.txt', 'a\n')
  commitAll(repo, 'base')
  if (trackedTask) {
    write(repo, TASK, 'v1\n')
    commitAll(repo, 'tracked task')
  }
  return { base, repo }
}

// 在 base 下另建一份临时索引:从 HEAD(或空索引)读出,再按内容增改、按路径删除;返回该索引路径。
function buildIndex(base, repo, { empty = false, add = [], remove = [] } = {}) {
  const idx = path.join(base, `index-${tmpRoots.length}-${Math.random().toString(36).slice(2)}`)
  const env = { GIT_INDEX_FILE: idx }
  expect(git(repo, env, 'read-tree', ...(empty ? ['--empty'] : ['HEAD'])).status).toBe(0)
  for (const [relPath, content] of add) {
    const blob = spawnSync('git', ['hash-object', '-w', '--stdin'], { cwd: repo, input: content, encoding: 'utf8' })
    expect(blob.status).toBe(0)
    expect(git(repo, env, 'update-index', '--add', '--cacheinfo', `100644,${blob.stdout.trim()},${relPath}`).status).toBe(0)
  }
  for (const relPath of remove) {
    expect(git(repo, env, 'update-index', '--force-remove', '--', relPath).status).toBe(0)
  }
  return idx
}

function run(cwd, idx) {
  return spawnSync('sh', [SCRIPT], { cwd, env: { ...process.env, GIT_INDEX_FILE: idx }, encoding: 'utf8' })
}

describe('reject_tracked_trellis_tasks', () => {
  it('暂存集里没有任务档时放行(含 .trellis 下非 tasks 的路径)', () => {
    const { base, repo } = fixture()
    const idx = buildIndex(base, repo, {
      add: [['apps/frontend/x.ts', 'export const x = 1\n'], ['.trellis/workspace/dev/journal-1.md', '# 日志\n']],
    })
    const result = run(repo, idx)
    expect(result.status).toBe(0)
    expect(result.stderr).toBe('')
  })

  it('新增或改动的任务档被拦,并点名路径', () => {
    const { base, repo } = fixture()
    const idx = buildIndex(base, repo, { add: [[TASK, '# prd\n']] })
    const result = run(repo, idx)
    expect(result.status).toBe(1)
    expect(result.stderr).toContain('.trellis/tasks/ 不入库')
    expect(result.stderr).toContain(TASK)
  })

  it('历史遗留的已跟踪任务档:改动被拦,删除(解除跟踪)放行', () => {
    const { base, repo } = fixture({ trackedTask: true })

    const modified = run(repo, buildIndex(base, repo, { add: [[TASK, 'v2\n']] }))
    expect(modified.status).toBe(1)
    expect(modified.stderr).toContain(TASK)

    const removed = run(repo, buildIndex(base, repo, { remove: [TASK] }))
    expect(removed.status).toBe(0)
  })

  it('还没提交过(无 HEAD)的仓库同样拦', () => {
    const base = fs.mkdtempSync(path.join(os.tmpdir(), 'mystudio-reject-trellis-tasks-'))
    tmpRoots.push(base)
    const repo = makeRepo(base)
    const idx = buildIndex(base, repo, { empty: true, add: [[TASK, '# prd\n']] })
    const result = run(repo, idx)
    expect(result.status).toBe(1)
    expect(result.stderr).toContain(TASK)
  })

  it('从仓库子目录调用同样拦(钩子在 apps/ 下运行;裸相对路径会恒空的回归锁)', () => {
    const { base, repo } = fixture()
    const idx = buildIndex(base, repo, { add: [[TASK, '# prd\n']] })
    const sub = path.join(repo, 'apps')
    fs.mkdirSync(sub)
    const result = run(sub, idx)
    expect(result.status).toBe(1)
    expect(result.stderr).toContain(TASK)
  })

  it('改名进任务档(已跟踪文件移到 .trellis/tasks/)同样拦', () => {
    const { base, repo } = fixture()
    const moved = '.trellis/tasks/a.txt'
    const idx = buildIndex(base, repo, { add: [[moved, 'a\n']], remove: ['a.txt'] })
    const result = run(repo, idx)
    expect(result.status).toBe(1)
    expect(result.stderr).toContain(moved)
  })

  it('裸仓库(有 .git、无工作树)拒绝,不静默放行', () => {
    const base = fs.mkdtempSync(path.join(os.tmpdir(), 'mystudio-reject-trellis-tasks-'))
    tmpRoots.push(base)
    const bare = path.join(base, 'bare.git')
    fs.mkdirSync(bare)
    expect(git(bare, {}, 'init', '-q', '--bare').status).toBe(0)
    const result = run(bare, path.join(base, 'index'))
    expect(result.status).toBe(1)
    expect(result.stderr).toContain('git')
  })

  it('读不到暂存集(索引损坏)时拒绝,不被吞成放行', () => {
    const { base, repo } = fixture()
    const idx = path.join(base, 'corrupt-index')
    fs.writeFileSync(idx, 'not an index file')
    const result = run(repo, idx)
    expect(result.status).toBe(1)
    expect(result.stderr).toContain('暂存集')
  })

  it('不在 git 工作树内时拒绝,不静默放行', () => {
    const base = fs.mkdtempSync(path.join(os.tmpdir(), 'mystudio-reject-trellis-tasks-'))
    tmpRoots.push(base)
    const bare = path.join(base, 'not-a-repo')
    fs.mkdirSync(bare)
    const result = run(bare, path.join(base, 'index'))
    expect(result.status).toBe(1)
    expect(result.stderr).toContain('git')
  })
})
