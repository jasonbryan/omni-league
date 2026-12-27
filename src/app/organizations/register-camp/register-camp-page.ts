import { ChangeDetectionStrategy, Component } from '@angular/core';
import { ProgramRegistration } from '../register-program/program-registration';
import { RegisterProgram } from '../register-program/register-program';
import { CampRegistration } from './camp-registration';

@Component({
  selector: 'app-register-camp-page',
  imports: [RegisterProgram],
  providers: [{ provide: ProgramRegistration, useClass: CampRegistration }],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<app-register-program />`,
})
export class RegisterCampPage {}
