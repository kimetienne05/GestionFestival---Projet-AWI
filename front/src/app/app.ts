import { Component } from '@angular/core';
import { RouterOutlet } from '@angular/router';
import { Bandeau } from './core/layout/bandeau/bandeau';
import { Reauthentification } from './core/reauthentification/reauthentification';

@Component({
  selector: 'app-root',
  imports: [RouterOutlet, Bandeau, Reauthentification],
  templateUrl: './app.html',
})
export class App {}
