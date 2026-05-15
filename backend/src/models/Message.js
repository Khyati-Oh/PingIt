import mongoose from 'mongoose';

const attachmentSchema = new mongoose.Schema(
  {
    url: { type: String, required: true },
    mime: { type: String, required: true },
    name: { type: String, required: true },
    kind: { type: String, enum: ['image', 'file'], required: true },
  },
  { _id: false }
);

const messageSchema = new mongoose.Schema(
  {
    from: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    /** Direct message recipient (omit when `room` is set). */
    to: { type: mongoose.Schema.Types.ObjectId, ref: 'User', index: true },
    /** Group / collaboration room (omit for 1:1). */
    room: { type: mongoose.Schema.Types.ObjectId, ref: 'Room', index: true },
    body: { type: String, trim: true, maxlength: 8000, default: '' },
    attachment: { type: attachmentSchema, default: undefined },
    /** Direct messages only: recipient read time. */
    readAt: { type: Date, default: null, index: true },
  },
  { timestamps: true }
);

messageSchema.pre('validate', async function () {
  const hasText = typeof this.body === 'string' && this.body.trim().length > 0;
  const a = this.attachment;
  const hasAtt =
    a &&
    typeof a.url === 'string' &&
    a.url.length > 0 &&
    typeof a.mime === 'string' &&
    typeof a.name === 'string' &&
    (a.kind === 'image' || a.kind === 'file');
  if (!hasText && !hasAtt) {
    this.invalidate('body', 'Message must include text or an attachment');
  }

  const hasRoom = !!this.room;
  const hasTo = !!this.to;
  if (hasRoom && hasTo) {
    this.invalidate('room', 'Group messages cannot include a direct recipient');
  } else if (!hasRoom && !hasTo) {
    this.invalidate('to', 'Direct messages require a recipient');
  }
});

messageSchema.index({ from: 1, to: 1, createdAt: -1 });
messageSchema.index({ room: 1, _id: -1 });

export const Message = mongoose.model('Message', messageSchema);
