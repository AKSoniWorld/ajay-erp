import { Transform } from 'class-transformer';
import { IsOptional, Matches } from 'class-validator';
import { INDIAN_MOBILE_REGEX, MOBILE_RULE, cleanMobile } from '@ajay/shared';

const together = (...all: PropertyDecorator[]): PropertyDecorator => (target, key) => { for (const d of all) d(target, key); };
const rule = () => Matches(INDIAN_MOBILE_REGEX, { message: MOBILE_RULE });

/** A mobile number, as every form of the system takes it: with +91, 0 or spaces it is cleaned first, and only 10 digits from 6 to 9 are kept. */
export const Mobile = () => together(Transform(({ value }) => (typeof value === 'string' ? cleanMobile(value) : value)), rule());
/** The same where it is not required. An empty text takes the number off. */
export const OptionalMobile = () => together(IsOptional(), Transform(({ value }) => (typeof value === 'string' ? cleanMobile(value) || null : value)), rule());
