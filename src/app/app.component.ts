import { Component, OnInit, inject } from '@angular/core';
import { RouterOutlet } from '@angular/router';
import { MapService } from './core/services/map.service';
import { StorageService } from './core/services/storage.service';

@Component({
  selector: 'app-root',
  standalone: true,
  imports: [RouterOutlet],
  template: `<router-outlet />`,
})
export class AppComponent implements OnInit {
  private readonly storage = inject(StorageService);
  private readonly maps = inject(MapService);

  ngOnInit(): void {
    // Поднимаем рекорд, рейтинг и прогресс уровней из офлайн-хранилища.
    void this.storage.init();
    void this.maps.init();
  }
}
