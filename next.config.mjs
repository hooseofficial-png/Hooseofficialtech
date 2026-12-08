/** @type {import('next').NextConfig} */
// Chromium (Official Letter PDFs) must stay a real node_modules package, and its compressed binary must ship with the routes that use it.
const chromiumBin = ['./node_modules/@sparticuz/chromium/bin/**'];
const nextConfig = {
  reactStrictMode: true,
  experimental: {
    serverComponentsExternalPackages: ['@sparticuz/chromium', 'puppeteer-core'],
    outputFileTracingIncludes: { '/api/admin/recruit': chromiumBin, '/api/admin/line/[id]': chromiumBin }
  }
};
export default nextConfig;
