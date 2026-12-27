import { ChangeDetectionStrategy, Component } from '@angular/core';
import { ProgramRegistration } from '../register-program/program-registration';
import { RegisterProgram } from '../register-program/register-program';
import { TrainingRegistration } from './training-registration';

@Component({
  selector: 'app-register-training-page',
  imports: [RegisterProgram],
  providers: [{ provide: ProgramRegistration, useClass: TrainingRegistration }],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<app-register-program />`,
})
export class RegisterTrainingPage {}
