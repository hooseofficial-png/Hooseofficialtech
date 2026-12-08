/** @type {import('next').NextConfig} */
// Chromium (PDF letters) must stay a real node_modules package, not bundled.
const nextConfig = { reactStrictMode: true, experimental: { serverComponentsExternalPackages: ['@sparticuz/chromium', 'puppeteer-core'] } };
export default nextConfig;
