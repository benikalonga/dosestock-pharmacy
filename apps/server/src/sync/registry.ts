import { pharmacyCommands } from '../domain/pharmacy';
import type { CommandRegistry } from './engine';

export const registry: CommandRegistry = {
  ...pharmacyCommands,
};
