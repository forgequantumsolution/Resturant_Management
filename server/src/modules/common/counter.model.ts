import { Schema, model, type ClientSession } from 'mongoose';

/** Atomic, gap-free-per-scope sequences for human-readable document numbers (INV-0001, PO-0001 ...). */
const counterSchema = new Schema({ _id: String, seq: { type: Number, default: 0 } }, { versionKey: false });
export const Counter = model('Counter', counterSchema);

export async function nextNumber(scope: string, prefix: string, session?: ClientSession, pad = 5) {
  const c = await Counter.findOneAndUpdate({ _id: scope }, { $inc: { seq: 1 } }, { upsert: true, returnDocument: 'after', session });
  return `${prefix}-${String(c!.seq).padStart(pad, '0')}`;
}
