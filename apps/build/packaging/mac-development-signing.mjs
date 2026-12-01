import { execFileSync } from 'node:child_process';

const defaultsDomain = 'com.my.manying-studio.build';
const defaultsKey = 'MacDevelopmentSigningCertificateSHA1';
const sha1Pattern = /^[0-9A-F]{40}$/i;
const commandOptions = {
  encoding: 'utf8',
  timeout: 10_000,
  maxBuffer: 1024 * 1024,
  stdio: ['ignore', 'pipe', 'pipe'],
};

export function resolveMacDevelopmentSigningHash() {
  if (process.env.GITHUB_ACTIONS === 'true') return null;

  let hash;
  try {
    hash = execFileSync('/usr/bin/defaults', ['read', defaultsDomain, defaultsKey], commandOptions)
      .trim().toUpperCase();
  } catch {
    throw new Error(`Cannot read the pinned Mac signing certificate: ${defaultsDomain} ${defaultsKey}.`);
  }
  if (!sha1Pattern.test(hash)) {
    throw new Error(`${defaultsDomain} ${defaultsKey} must contain a 40-character SHA-1 hash.`);
  }

  let identities;
  try {
    identities = execFileSync('/usr/bin/security', ['find-identity', '-v', '-p', 'codesigning'], commandOptions);
  } catch {
    throw new Error('Cannot query valid Mac code-signing identities with /usr/bin/security.');
  }
  const found = identities.split('\n').some((line) => {
    const match = line.match(/^\s*\d+\)\s+([0-9A-Fa-f]{40})\s+"Apple Development: [^"]+"\s*$/);
    return match?.[1].toUpperCase() === hash;
  });
  if (!found) {
    throw new Error('The pinned Mac signing certificate is not a valid Apple Development identity in the keychain.');
  }
  return hash;
}

export function macDevelopmentSignatureArgs(hash) {
  if (typeof hash !== 'string' || !sha1Pattern.test(hash)) {
    throw new Error('Mac signature verification requires a 40-character certificate SHA-1 hash.');
  }
  return [
    '--verify', '--deep', '--strict', '-R',
    `=anchor apple generic and identifier "com.my.manying-studio" and certificate leaf = H"${hash.toUpperCase()}"`,
  ];
}
