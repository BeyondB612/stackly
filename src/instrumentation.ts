export async function register() {
  if (process.env.NEXT_RUNTIME === 'nodejs') {
    const { getStorage } = await import('@/lib/storage');
    await getStorage();
  }
}
