export interface POItem { _id: string; ingredient: string; name: string; unit: string; quantity: number; unitPrice: number; taxRate: number; receivedQty: number; returnedQty: number; total: number }
export interface PODetail {
  _id: string; number: string; status: string; paymentStatus: string; expectedDate?: string; createdAt: string; notes?: string; rejectionReason?: string;
  supplier: { _id: string; name: string; outstanding: number; phone?: string; email?: string; contactPerson?: string; paymentTermsDays?: number; gstin?: string };
  requestedBy?: { name: string }; approvedBy?: { name: string }; approvedAt?: string;
  items: POItem[]; subtotal: number; taxTotal: number; grandTotal: number; paidAmount: number;
  invoice?: { number?: string; date?: string; amount?: number; dueDate?: string };
  timeline: { status: string; at: string; by?: { name: string }; note?: string }[];
  grns: { _id: string; number: string; createdAt: string; qcStatus: string; totalValue: number; notes?: string; receivedBy?: { name: string }; items: { name: string; unit: string; receivedQty: number; acceptedQty: number; rejectedQty: number; batchNo?: string; expiryDate?: string; qcNotes?: string }[] }[];
  returns: { _id: string; number: string; createdAt: string; reason?: string; totalValue: number; items: { name: string; quantity: number }[] }[];
  payments: { _id: string; number?: string; amount: number; method: string; reference?: string; paidAt: string }[];
}
