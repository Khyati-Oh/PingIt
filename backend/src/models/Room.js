import mongoose from 'mongoose';

const roomSchema = new mongoose.Schema(
  {
    name: { type: String, trim: true, maxlength: 80, default: 'Group chat' },
    members: [{ type: mongoose.Schema.Types.ObjectId, ref: 'User' }],
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  },
  { timestamps: true }
);

roomSchema.index({ members: 1 });

roomSchema.pre('validate', async function () {
  const ids = this.members || [];
  const unique = new Set(ids.map((id) => id.toString()));
  if (unique.size < 2) {
    this.invalidate('members', 'A group needs at least two distinct members');
  }
});

export const Room = mongoose.model('Room', roomSchema);
