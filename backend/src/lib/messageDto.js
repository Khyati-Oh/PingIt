export function readAtToIso(readAt) {
  if (!readAt) return null;
  return readAt instanceof Date ? readAt.toISOString() : readAt;
}

export function attachmentFromDoc(att) {
  if (!att || !att.url) return null;
  return {
    url: att.url,
    mime: att.mime,
    name: att.name,
    kind: att.kind,
  };
}

export function messageToClient(doc) {
  const createdAt =
    doc.createdAt instanceof Date ? doc.createdAt.toISOString() : doc.createdAt;
  const attachment = attachmentFromDoc(doc.attachment);

  if (doc.room) {
    return {
      id: doc._id.toString(),
      from: doc.from.toString(),
      to: null,
      roomId: doc.room.toString(),
      body: doc.body ?? '',
      createdAt,
      readAt: null,
      attachment,
    };
  }

  return {
    id: doc._id.toString(),
    from: doc.from.toString(),
    to: doc.to ? doc.to.toString() : null,
    roomId: null,
    body: doc.body ?? '',
    createdAt,
    readAt: readAtToIso(doc.readAt),
    attachment,
  };
}
