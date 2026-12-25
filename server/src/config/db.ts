import mongoose, { ClientSession } from 'mongoose';
import { env } from './env';
import { logger } from './logger';

mongoose.set('strictQuery', true);

export async function connectDB(uri = env.MONGO_URI) {
  await mongoose.connect(uri);
  logger.info('MongoDB connected');
}

export async function disconnectDB() {
  await mongoose.disconnect();
}

/**
 * Runs `fn` inside a MongoDB transaction with automatic retry on transient errors.
 * All critical inventory/financial writes go through here so they commit atomically.
 */
export async function withTransaction<T>(fn: (session: ClientSession) => Promise<T>): Promise<T> {
  const session = await mongoose.startSession();
  try {
    let result!: T;
    await session.withTransaction(async () => {
      result = await fn(session);
    });
    return result;
  } finally {
    await session.endSession();
  }
}
