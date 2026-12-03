// @vitest-environment node
// run-python-tests.mjs 自测:可选目录域(测试随本机 Trellis 工具走、不入库)缺目录时整域 skipped 的判定。
// 只测纯函数与域表,不起子进程;夹具目录住在临时目录里。
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { buildDomains, missingOptionalDir, rejectAllSkipped } from './run-python-tests.mjs'

const tmpRoots = []

afterEach(() => {
  while (tmpRoots.length) fs.rmSync(tmpRoots.pop(), { recursive: true, force: true })
})

function tempDir() {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'mystudio-python-tests-'))
  tmpRoots.push(base)
  return base
}

describe('run-python-tests 可选目录域', () => {
  it('选中域全部 skipped(零用例执行)时给出拒绝理由,与平台维度的「拒绝全 skip 判绿」对称', () => {
    expect(rejectAllSkipped([{ name: 'trellis', status: 'skipped' }])).toContain('拒绝判绿')
    expect(rejectAllSkipped([
      { name: 'trellis', status: 'skipped' },
      { name: 'engines', status: 'passed' },
    ])).toBeNull()
    expect(rejectAllSkipped([{ name: 'engines', status: 'failed' }])).toBeNull()
    expect(rejectAllSkipped([])).toBeNull()
  })

  it('trellis 域声明的可选目录就是它实际跑的测试目录', () => {
    const trellis = buildDomains().find((domain) => domain.name === 'trellis')
    expect(trellis.optionalDir).toBe('.trellis/scripts/tests')
    expect(trellis.args).toContain('.trellis/scripts/tests')
  })

  it('可选目录缺失 → 返回跳过原因;目录在或未声明 → null', () => {
    const base = tempDir()
    const domain = { name: 'trellis', cwd: base, optionalDir: '.trellis/scripts/tests' }
    expect(missingOptionalDir(domain)).toContain('.trellis/scripts/tests')
    fs.mkdirSync(path.join(base, '.trellis/scripts/tests'), { recursive: true })
    expect(missingOptionalDir(domain)).toBeNull()
    expect(missingOptionalDir({ name: 'engines', cwd: base })).toBeNull()
  })
})
