import { createTrainingFields } from './training-fields';
import { getTrainingRoot, hasTrainingDialog, isTrainingContext } from './training-form';
import { createTrainingLookup } from './training-lookup';
import { onCommand, sendReply } from './training-protocol';
import { observeTrainingUpload } from './training-upload';

export function startTrainingMain(frame: Window): void {
  if (!isTrainingContext(frame)) return;
  observeTrainingUpload(frame);
  const lookup = createTrainingLookup(frame);
  const fields = createTrainingFields(frame);
  const doc = frame.document;
  onCommand(doc, (command, target) => {
    if (command.kind === 'cancel') {
      // The panel also closes because its form was hidden, so the owner need not be visible.
      lookup.cancel(target);
      return;
    }
    const root = getTrainingRoot(frame);
    if (!root || target !== root) return;
    if (command.kind === 'fill') {
      sendReply(root, { kind: 'fill', applied: fields.fill(root, command.values) });
    } else if (command.kind === 'select') {
      const { field, value } = command;
      const applied = !lookup.pending && !hasTrainingDialog(doc) && fields.select(root, field, value);
      sendReply(root, { kind: 'select', field, value, applied });
    } else if (lookup.pending) {
      sendReply(root, { kind: 'lookup', field: command.field, applied: false });
    } else {
      const { field } = command;
      lookup.start(root, command, ({ applied, cancelled }) => {
        sendReply(root, { kind: 'lookup', field, applied, ...(cancelled ? { cancelled } : {}) });
      });
    }
  });
}

if (typeof window !== 'undefined') startTrainingMain(window);
