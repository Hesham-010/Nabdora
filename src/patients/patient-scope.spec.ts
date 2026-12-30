import type { Permission } from '../auth/permissions.js';
import type { Clinic } from '../clinics/clinic.entity.js';
import { scopeOf } from './patient-scope.js';

const family = ['main', 'a', 'b'].map((id) => ({ id }) as Clinic);
const scope = (
  clinicId: string,
  permissions: Permission[],
  clinicIds = [clinicId],
) =>
  scopeOf(
    { id: 'u', clinicId, clinicIds, roleClinicIds: ['main'], permissions },
    family,
  );

describe('scopeOf', () => {
  it('shows nobody but followed patients without patients.viewAll', () => {
    expect(scope('main', ['patients.view']).places).toEqual([]);
    expect(scope('a', ['patients.view']).places).toEqual([]);
  });

  it('shows a branch its own patients, and the main clinic everyone', () => {
    expect(scope('a', ['patients.viewAll']).places).toEqual(['a']);
    expect(scope('main', ['patients.viewAll']).places).toEqual([
      'main',
      'a',
      'b',
    ]);
  });

  it('shows a branch everyone with branches.viewAll, but moves patients to itself only', () => {
    const all = scope(
      'a',
      ['patients.viewAll', 'branches.viewAll'],
      ['main', 'a', 'b'],
    );
    expect(all.places).toEqual(['main', 'a', 'b']);
    expect(all.placesToMove).toEqual(['a']);
    expect(scope('main', []).placesToMove).toEqual(['main', 'a', 'b']);
  });
});
