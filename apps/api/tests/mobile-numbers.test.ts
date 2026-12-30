import 'reflect-metadata';
import { describe, expect, it } from '@jest/globals';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { cleanMobile, mobileProblem } from '@ajay/shared';
import { LoginDto } from '../src/modules/auth/dto/auth.dto';
import { CreateCustomerDto, UpdateCustomerDto } from '../src/modules/customers/dto/customer.dto';
import { CreateKarigarDto } from '../src/modules/karigar/dto/karigar.dto';
import { CreateSupplierDto } from '../src/modules/suppliers/dto/supplier.dto';
import { InlineCustomerDto } from '../src/modules/sync/dto/sync.dto';

describe('a mobile number', () => {
  it('is kept as 10 digits, however it was typed or pasted', () => {
    for (const t of ['9876543210', '+91 98765 43210', '91-9876543210', '09876543210', '00919876543210', '(+91) 98765-43210', '\u202a+91 98765 43210\u202c', '\u096f\u096e\u096d\u096c\u096b\u096a\u0969\u0968\u0967\u0966']) expect([t, cleanMobile(t), mobileProblem(t)]).toEqual([t, '9876543210', null]);
    expect(cleanMobile('9198765432')).toBe('9198765432');                 // a number that itself starts with 91
  });
  it('says what is wrong', () => {
    expect([mobileProblem(''), mobileProblem(null), mobileProblem('98765 4321'), mobileProblem('98765432101'), mobileProblem('1234567890'), mobileProblem('98765abcde')])
      .toEqual(['Enter the mobile number', 'Enter the mobile number', 'A mobile number has 10 digits, this one has 9', 'A mobile number has 10 digits, this one has 11', 'A mobile number starts with 6, 7, 8 or 9', 'A mobile number has only digits']);
  });
});

/** The real checks of the server, as they run on every request. */
const send = async (Dto: any, body: any) => { const d: any = plainToInstance(Dto, body), e = await validate(d); return { mobile: d.mobile, errors: e.flatMap(x => Object.values(x.constraints ?? {})) }; };
const RULE = ['A mobile number has 10 digits and starts with 6, 7, 8 or 9'];
describe('the server', () => {
  it.each([['customer', CreateCustomerDto, { name: 'Anita' }], ['customer made without internet', InlineCustomerDto, { name: 'Anita' }], ['sign-in', LoginDto, { password: 'x' }]] as [string, any, any][])('%s: needed, cleaned, refused with words', async (_n, Dto, rest) => {
    expect(await send(Dto, { ...rest, mobile: '+91 98765 43210' })).toEqual({ mobile: '9876543210', errors: [] });
    for (const mobile of ['12345', '1234567890', '98765432101', '', null, undefined, 9876543210]) expect([mobile, (await send(Dto, { ...rest, mobile })).errors]).toEqual([mobile, RULE]);
  });
  it.each([['karigar', CreateKarigarDto], ['vendor', CreateSupplierDto]] as [string, any][])('%s: may be left out, but not be wrong', async (_n, Dto) => {
    expect((await send(Dto, { name: 'Ramesh' })).errors).toEqual([]); expect(await send(Dto, { name: 'Ramesh', mobile: ' ' })).toEqual({ mobile: null, errors: [] });
    expect(await send(Dto, { name: 'Ramesh', mobile: '098765 43210' })).toEqual({ mobile: '9876543210', errors: [] }); expect((await send(Dto, { name: 'Ramesh', mobile: '12345678' })).errors).toEqual(RULE);
  });
  it('changing a customer without his number leaves it alone', async () => { expect((await send(UpdateCustomerDto, { name: 'Anita' })).errors).toEqual([]); });
});
