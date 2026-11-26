import { Component } from '@angular/core';
import { RouterOutlet } from '@angular/router';
import { Bandeau } from './core/layout/bandeau/bandeau';


@Component({
  selector: 'app-root',
  imports: [RouterOutlet, Bandeau],
  templateUrl: './app.html',
})
export class App {}
