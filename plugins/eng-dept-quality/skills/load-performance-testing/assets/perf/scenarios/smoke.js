import { summaryTrendStats, summaryWriter, thresholds } from '../lib/config.js';
import { readJourney } from '../lib/journey.js';

export const options = { vus: 1, iterations: 20, thresholds, summaryTrendStats };
export default readJourney;
export const handleSummary = summaryWriter('smoke');
