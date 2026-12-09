import { Component, inject, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatSelectModule } from '@angular/material/select';
import { TranslatePipe } from '@ngx-translate/core';

export interface ConfirmChoice {
  label: string;
  current: string;
  options: readonly { value: string; label: string }[];
}

export interface ConfirmDialogData {
  title: string;
  message: string;
  confirm: string;
  /** Si hi és, cal triar un valor diferent de l'actual abans de confirmar (p. ex., el rol nou). */
  choice?: ConfirmChoice;
}

/**
 * Confirmació d'una acció de l'administració. Es tanca amb `true` o, si hi ha una tria, amb el valor
 * triat; si es cancel·la, amb `undefined`.
 */
@Component({
  selector: 'er-confirm-dialog',
  imports: [MatDialogModule, MatButtonModule, MatFormFieldModule, MatSelectModule, TranslatePipe],
  template: `
    <h2 mat-dialog-title>{{ data.title }}</h2>
    <mat-dialog-content>
      <p>{{ data.message }}</p>
      @if (data.choice; as choice) {
        <mat-form-field appearance="outline">
          <mat-label>{{ choice.label }}</mat-label>
          <mat-select [value]="selected()" (selectionChange)="selected.set($event.value)">
            @for (option of choice.options; track option.value) {
              <mat-option [value]="option.value">{{ option.label }}</mat-option>
            }
          </mat-select>
        </mat-form-field>
      }
    </mat-dialog-content>
    <mat-dialog-actions align="end">
      <button mat-button type="button" mat-dialog-close>
        {{ 'common.actions.cancel' | translate }}
      </button>
      <button
        mat-flat-button
        type="button"
        [disabled]="data.choice && selected() === data.choice.current"
        (click)="confirm()"
      >
        {{ data.confirm }}
      </button>
    </mat-dialog-actions>
  `,
  styles: `
    mat-form-field {
      width: 100%;
    }
  `,
})
export class ConfirmDialogComponent {
  protected readonly data = inject<ConfirmDialogData>(MAT_DIALOG_DATA);
  private readonly ref = inject(MatDialogRef<ConfirmDialogComponent, string | true>);
  protected readonly selected = signal(this.data.choice?.current ?? '');

  protected confirm(): void {
    this.ref.close(this.data.choice ? this.selected() : true);
  }
}
