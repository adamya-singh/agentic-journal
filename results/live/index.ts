// Every live check, one file per area of results/list.md.
import type { LiveCheck } from '../kit/types';
import { checks as asks } from './asks';
import { checks as compass } from './compass';
import { checks as exp } from './exp';
import { checks as home } from './home';
import { checks as jobs } from './jobs';
import { checks as media } from './media';
import { checks as practice } from './practice';
import { checks as school } from './school';
import { checks as system } from './system';
import { checks as tasks } from './tasks';

export const checks: LiveCheck[] = [...home, ...tasks, ...asks, ...jobs, ...school, ...compass, ...practice, ...media, ...exp, ...system];
