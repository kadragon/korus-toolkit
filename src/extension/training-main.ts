import { createTrainingFields } from './training-fields';
import {
  decodeCommand, getTrainingRoot, hasTrainingDialog, isTrainingContext, requestEvent, responseEvent,
} from './training-form';
import { createTrainingLookup } from './training-lookup';
import { observeTrainingUpload } from './training-upload';

export function startTrainingMain(frame: Window): void {
  if (!isTrainingContext(frame)) return;
  observeTrainingUpload(frame);
  const lookup = createTrainingLookup(frame);
  const fields = createTrainingFields(frame);
  const doc = frame.document;
  doc.addEventListener(requestEvent, event => {
    const command = decodeCommand((event as CustomEvent<unknown>).detail);
    if (!command) return;
    if (command.kind === 'cancel') {
      // The panel also closes because its form was hidden, so the owner need not be visible.
      lookup.cancel(event.target);
      return;
    }
    const root = getTrainingRoot(frame);
    if (!root || event.target !== root) return;
    const reply = (data: object) => root.dispatchEvent(new doc.defaultView!.CustomEvent(responseEvent, {
      detail: JSON.stringify(data),
    }));
    if (command.kind === 'fill') {
      reply({ kind: 'fill', applied: fields.fill(root, command.values) });
    } else if (command.kind === 'select') {
      const { field, value } = command;
      const applied = !lookup.pending && !hasTrainingDialog(doc) && fields.select(root, field, value);
      reply({ kind: 'select', field, value, applied });
    } else if (lookup.pending) {
      reply({ kind: 'lookup', field: command.field, applied: false });
    } else {
      const { field } = command;
      lookup.start(root, command, ({ applied, cancelled }) => {
        reply({ kind: 'lookup', field, applied, ...(cancelled ? { cancelled } : {}) });
      });
    }
  }, true);
}

if (typeof window !== 'undefined') startTrainingMain(window);
