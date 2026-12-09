import { Component, inject } from '@angular/core';
import { IonBadge, IonIcon, IonLabel, IonTabBar, IonTabButton, IonTabs } from '@ionic/angular';
import { TranslatePipe } from '@ngx-translate/core';
import { addIcons } from 'ionicons';
import {
  barbellOutline,
  calendarOutline,
  chatbubbleOutline,
  settingsOutline,
  videocamOutline,
} from 'ionicons/icons';
import { ChatStore } from '../chat/chat.store';
import { TABS } from './tabs.config';

@Component({
  selector: 'er-tabs',
  imports: [IonTabs, IonTabBar, IonTabButton, IonIcon, IonLabel, IonBadge, TranslatePipe],
  template: `
    <ion-tabs>
      <ion-tab-bar slot="bottom">
        @for (tab of tabs; track tab.path) {
          <ion-tab-button [tab]="tab.path">
            <ion-icon [name]="tab.icon" aria-hidden="true" />
            <ion-label>{{ tab.labelKey | translate }}</ion-label>
            <!-- Globus vermell de no llegits; el nombre també es llegeix en text. -->
            @if (tab.path === 'xat' && chat.unread() > 0) {
              <ion-badge color="danger" aria-hidden="true">{{ chat.unread() }}</ion-badge>
              <span class="er-visually-hidden"
                >,
                {{
                  (chat.unread() === 1 ? 'common.tabs.unread.one' : 'common.tabs.unread.other')
                    | translate: { count: chat.unread() }
                }}</span
              >
            }
          </ion-tab-button>
        }
      </ion-tab-bar>
    </ion-tabs>
  `,
})
export class TabsPage {
  protected readonly tabs = TABS;
  protected readonly chat = inject(ChatStore);

  constructor() {
    addIcons({
      barbellOutline,
      chatbubbleOutline,
      videocamOutline,
      calendarOutline,
      settingsOutline,
    });
  }
}
