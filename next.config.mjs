import { PHASE_PRODUCTION_BUILD } from 'next/constants.js';

export default phase => {
  if (phase !== PHASE_PRODUCTION_BUILD && !['ADMIN_EMAIL', 'ADMIN_PASSWORD_HASH', 'SESSION_SECRET'].every(k => process.env[k]))
    throw new Error('No admin account yet. Run: npm run admin:create');
  return {
    poweredByHeader: false, devIndicators: false, agentRules: false, experimental: { agentUpgrade: false },
    serverExternalPackages: ['@duckdb/node-api', 'dax-sql', 'better-auth', 'nodemailer'],
    headers: async () => [{
      source: '/:path*',
      headers: [
        { key: 'X-Content-Type-Options', value: 'nosniff' },
        { key: 'Referrer-Policy', value: 'same-origin' },
        { key: 'Content-Security-Policy', value: "frame-ancestors 'none'; object-src 'none'; base-uri 'none'; form-action 'self'; frame-src 'self'" },
      ],
    }, {
      // The frame that runs the custom visuals of a report: an origin of its own, and no way to any address.
      // The policy alone is not enough: a browser that is told to go to another website looks up its name and connects to it, and only then asks the policy.
      // A name can carry what the visual was given to draw. Connection-Allowlist forbids that too (measured in Edge 159 and Chrome 156; Firefox and Safari not tried).
      source: '/visual.html',
      headers: [{ key: 'Content-Security-Policy', value: "sandbox allow-scripts; default-src 'none'; script-src 'unsafe-inline' 'unsafe-eval'; style-src 'unsafe-inline'; img-src data: blob:; media-src data: blob:; font-src data:; form-action 'none'; base-uri 'none'; frame-ancestors 'self'; require-trusted-types-for 'script'; trusted-types default" }, { key: 'Connection-Allowlist', value: '()' }, { key: 'X-DNS-Prefetch-Control', value: 'off' }],
    }],
  };
};
