import { testDatabaseUrl } from './env';

const url = testDatabaseUrl();
process.env.DATABASE_URL = url;
process.env.DIRECT_URL = url;
process.env.JWT_SECRET = 'test-jwt-secret-that-is-long-enough';
process.env.TOKEN_ENCRYPTION_KEY = Buffer.alloc(32, 7).toString('base64');
process.env.NEXT_PUBLIC_APP_URL = 'http://localhost:3000';
process.env.SHOPIFY_API_KEY = 'shopify-key';
process.env.SHOPIFY_API_SECRET = 'shopify-secret';
process.env.GOOGLE_CLIENT_ID = 'google-id';
process.env.GOOGLE_CLIENT_SECRET = 'google-secret';
