import React from 'react';
import { ArrowRight, Buildings, Camera, FileVideo, HardDrives } from '@phosphor-icons/react';
import { GOAL_GUIDE_TASKS } from './goal-guide.mjs';
import './goal-guide.css';
import SignalScene from './SignalScene.jsx';

const icons = { watch: Camera, recording: FileVideo, backup: HardDrives, facility: Buildings };

export default function GoalGuide({ onChoose }) {
  return <section className="goal-guide" aria-labelledby="goal-guide-heading">
    <div className="goal-guide-heading"><p className="eyebrow"><span className="visual-kicker-line"/>YOUR LOCAL VISION WORKSPACE</p>
      <h2 id="goal-guide-heading">See the moment.<br/><span>Understand the movement.</span></h2>
      <p>Bring cameras, recordings and space into focus. Choose a task. You stay in control.</p>
      <div className="visual-principles"><span>Local processing</span><span>Human review</span><span>Explicit control</span></div>
    </div>
    <SignalScene/>
    <div className="goal-guide-actions" role="group" aria-label="Choose your next task">
      {GOAL_GUIDE_TASKS.map(task => {
        const Icon = icons[task.id];
        return <button type="button" key={task.id} onClick={() => onChoose(task)}>
          <span className="goal-icon"><Icon size={23} aria-hidden="true" /></span><span><strong>{task.goalTitle}</strong><small>{task.goalDetail}</small></span><ArrowRight size={15} aria-hidden="true" />
        </button>;
      })}
    </div>
  </section>;
}
