import {Composition, staticFile} from 'remotion';
import {FPS} from './config';
import {parseLegs} from './csv';
import {Recap, type RecapProps} from './Recap';
import {buildSchedule} from './timeline';

export const Root = () => (
  <Composition
    id="Recap"
    component={Recap}
    fps={FPS}
    width={1080}
    height={1920}
    defaultProps={{csv: 'example.csv'} as RecapProps}
    calculateMetadata={async ({props}) => {
      const res = await fetch(staticFile(props.csv));
      if (!res.ok) throw new Error(`data/${props.csv} not found`);
      const legs = parseLegs(await res.text());
      const schedule = buildSchedule(legs);
      return {durationInFrames: schedule.durationInFrames, props: {...props, legs, schedule}};
    }}
  />
);
