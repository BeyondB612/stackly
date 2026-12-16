import { NextResponse } from 'next/server';
import { getStorage } from '@/lib/storage';

export async function GET() {
  await getStorage();
  return NextResponse.json({ status: 'ok', provider: process.env.STORAGE_PROVIDER ?? 'sqlite' });
}
